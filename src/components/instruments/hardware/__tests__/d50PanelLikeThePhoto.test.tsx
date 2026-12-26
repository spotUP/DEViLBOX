// Owner 2026-12-25: a D-50 hardware view like the photo of the real instrument, after the first panel was removed
// ("it sucks": a knob grid with a Roland label). The drawn panel shares its state with the knob editor, every control
// on it works or is marked inactive with its reason, and every value of the table can be reached from it.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { writeFileSync } from 'node:fs';
import { D50Hardware } from '../D50Hardware';
import { D50Controls } from '../../controls/D50Controls';
import { hasHardwareUI, hardwareUIIsDefault } from '../HardwareUIWrapper';
import { D50_PAGES, D50_PARAMS, D50_PLAYING } from '@/engine/d50/d50Params';

const engine = vi.hoisted(() => ({
  ensureInstrumentReady: vi.fn(async () => undefined),
  triggerNoteAttack: vi.fn(),
  triggerNoteRelease: vi.fn(),
}));
const screen = vi.hoisted(() => ({ isPhone: false }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => screen }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => engine }));
vi.mock('@stores/useInstrumentStore', () => {
  const state = { instruments: [{ id: 7, synthType: 'D50' }] };
  return { useInstrumentStore: Object.assign((pick: (s: typeof state) => unknown) => pick(state), { getState: () => state }) };
});
vi.mock('@/lib/presetImport', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/presetImport')>(),
  importPresetFiles: async () => ({
    errors: [],
    presets: [['Glass', 10], ['Choir', 20]].map(([name, b13]) => ({ name, config: { parameters: { b13 } } })),
  }),
}));
beforeEach(() => { for (const f of Object.values(engine)) f.mockClear(); screen.isPhone = false; });
afterEach(cleanup);

const byId = (id: string) => {
  const p = D50_PARAMS.find((x) => x.id === id);
  if (!p) throw new Error(id);
  return p;
};
/** The panel over a config that keeps what the panel writes, as the editor does. */
function panel(start: Record<string, unknown> = {}) {
  const state = { config: { parameters: start } as Record<string, unknown> };
  const onChange = vi.fn((updates: Record<string, unknown>) => {
    state.config = { ...state.config, ...updates };
    view.rerender(<D50Hardware config={state.config} onChange={onChange} instrumentId={7} />);
  });
  const view = render(<D50Hardware config={state.config} onChange={onChange} instrumentId={7} />);
  const stored = () => state.config.parameters as Record<string, number>;
  return { ...view, onChange, state, stored };
}

describe('D-50 drawn panel', () => {
  it('is the second view of the editor, which still opens on the knob panel', () => {
    expect(hasHardwareUI('D50')).toBe(true);
    expect(hardwareUIIsDefault('D50')).toBe(false);
  });

  it('on a phone sits in the touch frame with Zoom out, Zoom in and Fit width, and off a touch screen has none of it', () => {
    const desk = panel();
    expect(desk.container.querySelector('[data-faceplate-frame]')).toBeNull();
    cleanup();
    screen.isPhone = true;
    const { container, getByRole } = panel();
    expect(container.querySelector('[data-faceplate-frame] svg[aria-label="D-50 front panel"]')).toBeTruthy();
    for (const name of ['Zoom out', 'Zoom in', 'Fit width']) expect(getByRole('button', { name })).toBeTruthy();
  });

  it('is one drawing that scales with its panel', () => {
    const { getByLabelText } = panel();
    const svg = getByLabelText('D-50 front panel');
    expect(svg.getAttribute('viewBox')).toBe('0 0 1000 680');
    expect((svg as unknown as SVGSVGElement).style.width).toBe('100%');
  });

  it('steps through the patches of a loaded file and shows their names', async () => {
    const { getByLabelText, onChange, stored } = panel();
    expect(getByLabelText('Next Patch').getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(getByLabelText('D-50 patch file'), { target: { files: [new File([''], 'bank.syx')] } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(stored().b13).toBe(10);
    await waitFor(() => expect(getByLabelText('Display').textContent).toContain('1-1:'));
    fireEvent.click(getByLabelText('Next Patch'));
    expect(stored().b13).toBe(20);
    expect(getByLabelText('Display').textContent).toContain('1-2:');
    fireEvent.click(getByLabelText('Next Patch'));
    expect(stored().b13).toBe(10);
  });

  it('writes a slider into the config the knob editor shows, and names it on the display', () => {
    const time = byId('patch.portaTime');
    const { getByLabelText, state, stored } = panel();
    fireEvent.click(getByLabelText('Patch Select'));
    fireEvent.keyDown(getByLabelText(`Patch ${time.name}`), { key: 'End' });
    expect(stored()[time.key]).toBe(100);
    expect(getByLabelText('Display').textContent).toContain(`${time.name}: ${time.text(100)}`);
    cleanup();
    const editor = render(<D50Controls config={state.config} onChange={() => undefined} />);
    expect(editor.getAllByLabelText(time.label).some((k) => k.getAttribute('aria-valuenow') === '100')).toBe(true);
  });

  it('plays a key through the engine and lets it go', async () => {
    const { getByLabelText } = panel();
    const key = getByLabelText('Key C3');
    await act(async () => { fireEvent.pointerDown(key); });
    expect(engine.triggerNoteAttack).toHaveBeenCalledWith(7, 'C3', expect.any(Number), 0.8, expect.objectContaining({ id: 7 }));
    expect(key.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerUp(key);
    expect(engine.triggerNoteRelease).toHaveBeenCalledWith(7, 'C3', expect.any(Number), expect.objectContaining({ id: 7 }));
    expect(getByLabelText('Key C3').getAttribute('aria-pressed')).toBe('false');
  });

  it('marks every control it cannot serve, and those write nothing', () => {
    const { container, onChange } = panel();
    const inactive = [...container.querySelectorAll('[data-inactive]')];
    expect(inactive.map((el) => el.getAttribute('aria-label'))).toEqual(['Level Meter', 'Previous Patch', 'Next Patch', 'Help']);
    for (const el of inactive) {
      expect(el.getAttribute('aria-disabled')).toBe('true');
      expect(el.querySelector('title')?.textContent).toContain(el.getAttribute('data-inactive'));
      fireEvent.click(el);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it('moves real values with the buttons, the joystick and the volume', () => {
    const { getByLabelText, stored } = panel();
    fireEvent.click(getByLabelText('Chase'));
    expect(stored()[byId('patch.chaseSwitch').key]).toBe(1);
    expect(getByLabelText('Chase').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(getByLabelText('Portamento'));
    expect(stored()[byId('patch.portaSwitch').key]).toBe(1);

    const on = byId('lower.partialsOn');
    const before = on.defaultValue;
    fireEvent.click(getByLabelText('Lower Partial 2 On'));
    expect(stored()[on.key]).toBe(before ^ 2);

    const balance = byId('patch.toneBalance');
    fireEvent.keyDown(getByLabelText('Joystick'), { key: 'ArrowUp' });
    expect(stored()[balance.key]).toBe(Math.min(100, balance.defaultValue + 1));
    const partial = byId('upper.partialBalance');
    fireEvent.keyDown(getByLabelText('Joystick'), { key: 'ArrowRight' });
    expect(stored()[partial.key]).toBe(Math.min(100, partial.defaultValue + 1));

    fireEvent.keyDown(getByLabelText('Volume'), { key: 'Home' });
    expect(stored().volume).toBe(0);

    fireEvent.click(getByLabelText('Structure 5'));
    expect(stored()[byId('upper.structure').key]).toBe(4);
  });

  it('reaches every value of the table from its pages', () => {
    const { getByLabelText, container } = panel();
    const seen = new Set<string>();
    const note = () => { for (const el of container.querySelectorAll('[role="slider"]')) seen.add(el.getAttribute('aria-label') ?? ''); };
    for (const page of D50_PAGES) { fireEvent.click(getByLabelText(`${page.label} Select`)); note(); }
    fireEvent.click(getByLabelText('Option'));
    note();
    // Partials On is the four On-Off buttons
    const missing = D50_PAGES.flatMap((page) => page.sections.flatMap((s) => s.params)
      .filter((p) => !p.id.endsWith('partialsOn') && !seen.has(`${page.label} ${p.name}`)));
    expect(missing.map((p) => p.id)).toEqual([]);
    expect(D50_PLAYING.filter((p) => !seen.has(p.name)).map((p) => p.id)).toEqual([]);
    expect(seen.has('Volume')).toBe(true);
    expect(seen.size).toBe(D50_PARAMS.length - 2 + D50_PLAYING.length + 1 + 1); // and the joystick
  });

  // Render proof without a browser: D50_PANEL_SVG=<folder> writes the drawing of three pages for rsvg-convert.
  it.runIf(process.env.D50_PANEL_SVG)('draws itself to a file', () => {
    const { getByLabelText } = panel();
    const dump = (name: string) => writeFileSync(
      `${process.env.D50_PANEL_SVG}/${name}.svg`,
      getByLabelText('D-50 front panel').outerHTML.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '),
    );
    dump('tone');
    fireEvent.click(getByLabelText('Upper Partial 1 Select'));
    dump('partial');
    fireEvent.click(getByLabelText('Patch Select'));
    dump('patch');
  });
});

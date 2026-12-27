/** Save Preset / Load Preset of the Aelapse view: the file comes back as it went out, a foreign file changes nothing. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notify } from '@stores/useNotificationStore';
import { JUCE_ID_TO_STORE_KEY, loadAelapsePreset, saveAelapsePreset, toStored, toView, type AelapsePresetModule } from '../aelapsePreset';

const ids = Object.keys(JUCE_ID_TO_STORE_KEY);
const presetXml = (values: number[]) => `<?xml version="1.0" encoding="UTF-8"?>\n\n<Aelapse>\n${
  ids.map((id, i) => `  <PARAM id="${id}" value="${values[i]}"/>`).join('\n')}\n</Aelapse>\n`;

/** Stands in for the plug-in; its real XML reading and ranges are C++ and are not tested here. */
function fakeView(values: number[]) {
  const view = { values };
  const m: AelapsePresetModule = {
    _aelapse_ui_get_param: (i) => view.values[i],
    _aelapse_ui_get_param_count: () => view.values.length,
    ccall: vi.fn((name: string, _returns: string, _types: string[], args: string[]) => {
      if (name === 'aelapse_ui_preset_name') return 'dreamy';
      if (name === 'aelapse_ui_save_preset') return presetXml(view.values);
      view.values = [...args[1].matchAll(/ value="([^"]+)"/g)].map((v) => Number(v[1]));
      return 1;
    }),
  };
  return { view, m };
}
const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

afterEach(() => { vi.restoreAllMocks(); });

describe('Aelapse preset files', () => {
  const values = ids.map((_, i) => i / 20);

  it('loads what it saved', async () => {
    let file: Blob | undefined;
    let fileName = '';
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { file = blob as Blob; return 'blob:preset'; });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { fileName = this.download; });
    saveAelapsePreset(fakeView(values).m);
    expect(fileName).toBe('dreamy.preset');

    const { m } = fakeView(ids.map(() => 0));
    expect(loadAelapsePreset(m, fileName, await file!.arrayBuffer())).toEqual(values);
    expect(m.ccall).toHaveBeenCalledWith('aelapse_ui_load_preset', 'number', ['string', 'string'], ['dreamy', presetXml(values)]);
  });

  it.each([
    ['text', 'hello'],
    ['an empty file', ''],
    ['the preset of another plug-in', presetXml(values).replaceAll('Aelapse', 'OBXf')],
    ['a preset with a parameter missing', presetXml(values).replace(/.*springs_decay.*\n/, '')],
    ['a preset with an empty value', presetXml(values).replace(/(springs_decay" value=)"[^"]*"/, '$1""')],
  ])('refuses %s with a message and leaves the view alone', (_, text) => {
    const error = vi.spyOn(notify, 'error').mockImplementation(() => '');
    const { view, m } = fakeView(values);
    expect(loadAelapsePreset(m, 'other.preset', bytes(text))).toBeNull();
    expect(error).toHaveBeenCalledWith('other.preset is not an Aelapse preset. Nothing was changed.');
    expect(m.ccall).not.toHaveBeenCalled();
    expect(view.values).toEqual(values);
  });

  it('stores the three delay modes as the engine reads them', () => {
    expect([0, 0.5, 1].map((v) => toStored('delayMode', v))).toEqual([0, 1, 2]);
    expect([0, 1, 2].map((v) => toView('delayMode', v))).toEqual([0, 0.5, 1]);
  });
});

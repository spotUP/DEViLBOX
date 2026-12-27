/** The preset files of the Aelapse view: the plug-in's own `.preset` XML, saved from and loaded into its WASM view. */
import { downloadBytes } from '@lib/export/Cinter4ModSave';
import { notify } from '@stores/useNotificationStore';

/** JUCE parameter id (window._aelapseParamIds) to the effect's parameter key. By name: JUCE groups may reorder indices. */
export const JUCE_ID_TO_STORE_KEY: Record<string, string> = {
  'delay_active':     'delayActive',
  'delay_drywet':     'delayDryWet',
  'delay_seconds':    'delayTime',
  'delay_feedback':   'delayFeedback',
  'delay_cutoff_low': 'delayCutLow',
  'delay_cutoff_hi':  'delayCutHi',
  'delay_saturation': 'delaySaturation',
  'delay_drift':      'delayDrift',
  'delay_mode':       'delayMode',
  'springs_active':   'springsActive',
  'springs_drywet':   'springsDryWet',
  'springs_width':    'springsWidth',
  'springs_length':   'springsLength',
  'springs_decay':    'springsDecay',
  'springs_damp':     'springsDamp',
  'springs_shape':    'springsShape',
  'springs_tone':     'springsTone',
  'springs_scatter':  'springsScatter',
  'springs_chaos':    'springsChaos',
};

/** The view's 0..1 value as the effect stores it: 0..100, on/off as 100/0, the delay mode as 0, 1 or 2. */
export function toStored(key: string, value01: number): number {
  if (key === 'delayMode') return Math.round(value01 * 2);
  if (key === 'delayActive' || key === 'springsActive') return value01 > 0.5 ? 100 : 0;
  return value01 * 100;
}

export function toView(key: string, stored: number): number {
  return Math.max(0, Math.min(1, stored / (key === 'delayMode' ? 2 : 100)));
}

export interface AelapsePresetModule {
  _aelapse_ui_get_param: (index: number) => number;
  _aelapse_ui_get_param_count: () => number;
  ccall: (name: string, returns: 'string' | 'number', argTypes: string[], args: string[]) => string | number;
}

/** The plug-in takes any XML and would lose its values to a foreign file, so the page looks first. */
export function isAelapsePreset(text: string): boolean {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.querySelector('parsererror') || doc.documentElement?.tagName !== 'Aelapse') return false;
  const values = new Map([...doc.querySelectorAll('PARAM')].map((p) => [p.getAttribute('id'), p.getAttribute('value')]));
  return Object.keys(JUCE_ID_TO_STORE_KEY).every((id) => {
    const value = values.get(id)?.trim();
    return !!value && Number.isFinite(Number(value));
  });
}

export function saveAelapsePreset(m: AelapsePresetModule): void {
  const name = m.ccall('aelapse_ui_preset_name', 'string', [], []);
  const xml = m.ccall('aelapse_ui_save_preset', 'string', [], []);
  if (!xml) notify.error('The Aelapse preset could not be saved.');
  else downloadBytes(new TextEncoder().encode(String(xml)), `${name}.preset`);
}

/** Loads a preset file into the view and returns the view's values (0..1, by index), or null when the file is refused. */
export function loadAelapsePreset(m: AelapsePresetModule, fileName: string, bytes: ArrayBuffer): number[] | null {
  const text = new TextDecoder().decode(bytes);
  if (!isAelapsePreset(text)
    || !m.ccall('aelapse_ui_load_preset', 'number', ['string', 'string'], [fileName.replace(/\.preset$/i, ''), text])) {
    notify.error(`${fileName} is not an Aelapse preset. Nothing was changed.`);
    return null;
  }
  return Array.from({ length: m._aelapse_ui_get_param_count() }, (_, i) => m._aelapse_ui_get_param(i));
}

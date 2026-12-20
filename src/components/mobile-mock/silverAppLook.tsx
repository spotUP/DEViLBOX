/**
 * ?silver-look: Silver (day), Silver Night and night with instrument colour drawn over the real app,
 * so the owner can judge them in the tracker, mixer, synth editors and DJ view before they join the theme list.
 *
 * One source per thing: the tokens are DB303_SILVER and NIGHT_TOKENS, the lamp is lightRig, the metal is the
 * DB303 flake tile with the room's one pool of light. The window is the room: the pool and the shade are
 * `background-attachment: fixed`, so every surface shows its own part of the same light with no measuring.
 * shortcut: a surface inside a transformed ancestor gets its own pool (fixed falls back to scroll there);
 * measure with roomLight.measureRoom if such a surface shows a second hot spot.
 *
 * The owner's stored theme is not touched: the store's persistence goes to memory for this page load.
 */
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createJSONStorage } from 'zustand/middleware';
import { modernTheme, useThemeStore, type Theme, type ThemeColors } from '@stores/useThemeStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { instrumentColor, washOn } from '@stores/instrumentCategoryColors';
import { contrastRatio } from '@components/ui/controlColor';
import { Button } from '@components/ui/Button';
import { DB303_SILVER, Db303SilverDefs, FLAKE_IMAGE, SILVER_KEY, SILVER_KEY_DOWN, SILVER_POOL, SILVER_SHADE } from './Db303SilverLook';
import { lightRig, NIGHT_DISPLAY, NIGHT_FLAKE_VEIL_LAYER, NIGHT_KEY, NIGHT_KEY_DOWN, NIGHT_POOL, NIGHT_TOKENS, NIGHT_UNLIT, POOL_PEAK, type LightRig } from './hardwareLight';
import { SILVER_LIGHTS, type SilverLight } from './mobileMockFlag';

export const SILVER_THEME_ID = 'silver-mock-';

/** Pattern rows let 40 % of the metal behind the grid canvas through. */
const ROW_ALPHA = '99';

const DAY_TRACKER = {
  trackerRowEven: `#c6c4cc${ROW_ALPHA}`,
  trackerRowOdd: `#c6c4cc${ROW_ALPHA}`,
  trackerRowHighlight: '#aeabb6cc',
  trackerRowCurrent: '#a0a2a7',
  trackerRowCursor: '#c81e16',
  trackerBorder: '#5a5860',
  cellNote: '#232126',
  cellInstrument: '#6b3300',
  cellVolume: '#164527',
  cellEffect: '#153f63',
  cellAccent: '#7f100c',
  cellSlide: '#38383c',
  cellEmpty: '#8c8a92',
  playbackCursor: '#c81e16',
  currentRowText: '#121214',
  accentGlow: 'rgba(200, 30, 22, 0.25)',
} satisfies Partial<ThemeColors>;

const nightTracker = (rig: LightRig) => ({
  trackerRowEven: `#111116${ROW_ALPHA}`,
  trackerRowOdd: `#111116${ROW_ALPHA}`,
  trackerRowHighlight: '#1c1c23cc',
  trackerRowCurrent: '#26262e',
  trackerRowCursor: '#ff5a4a',
  trackerBorder: '#000000',
  cellNote: rig['--hwl-ink'],
  cellInstrument: '#ffd36b',
  cellVolume: '#7fe0a0',
  cellEffect: '#8fc7ff',
  cellAccent: '#ff9d5c',
  cellSlide: rig['--hwl-ink-dim'],
  cellEmpty: '#3a3a44',
  playbackCursor: '#ff5a4a',
  currentRowText: rig['--hwl-ink'],
  accentGlow: 'rgba(255, 90, 74, 0.25)',
}) satisfies Partial<ThemeColors>;

const kebab = (key: string): string => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** Token map (`--color-bg-secondary`) to theme keys (`bgSecondary`). Canvas painters need 6-digit hex, so the rig's custom properties are resolved and `#000` is spelled out. */
function tokenColors(tokens: Record<string, string>, rig: LightRig | null): Partial<ThemeColors> {
  const colors: Record<string, string> = {};
  for (const [name, raw] of Object.entries(tokens)) {
    const value = raw.replace(/var\((--hwl-[\w-]+)\)/, (_, property: keyof LightRig) => rig?.[property] ?? '');
    colors[name.slice('--color-'.length).replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())] = /^#\w{3}$/.test(value) ? `#${[...value.slice(1)].map((digit) => digit + digit).join('')}` : value;
  }
  return colors;
}

/** The theme for one panel light. `color` is the lamp of the instrument-colour night; null is the neutral lamp. */
export function silverTheme(light: SilverLight, color: string | null = null): Theme {
  const rig = light === 'day' ? null : lightRig(light === 'colour' ? color : null);
  return {
    ...modernTheme,
    id: `${SILVER_THEME_ID}${light}${light === 'colour' && color ? `-${color}` : ''}`,
    name: light === 'day' ? 'Silver' : 'Silver Night',
    colors: { ...modernTheme.colors, ...(rig ? { ...tokenColors(NIGHT_TOKENS, rig), ...nightTracker(rig) } : { ...tokenColors(DB303_SILVER as Record<string, string>, null), ...DAY_TRACKER }) },
  };
}

const TEXT_KEYS = ['text', 'textSecondary', 'textMuted', 'accent', 'accentSecondary', 'accentHighlight', 'warning', 'error', 'success', 'cellNote', 'cellInstrument', 'cellVolume', 'cellEffect', 'cellAccent', 'cellSlide'] as const satisfies readonly (keyof ThemeColors)[];
const SURFACE_KEYS = ['bg', 'bgSecondary', 'bgTertiary', 'trackerRowEven', 'trackerRowHighlight'] as const satisfies readonly (keyof ThemeColors)[];

/** Contrast of each text token on each surface, in the surface's plain colour and under the pool's peak. */
export function silverContrast(theme: Theme, rig: LightRig | null): { text: string; surface: string; ratio: number }[] {
  // The peaks of SILVER_POOL (white at .3) and NIGHT_POOL (the wash at POOL_PEAK).
  const peak = rig ? `rgba(${rig['--hwl-wash-rgb'].split(' ').join(',')},${POOL_PEAK})` : 'rgba(255,255,255,.3)';
  return SURFACE_KEYS.flatMap((surfaceKey) => {
    const flat = washOn(theme.colors[surfaceKey], theme.colors.bg);
    return TEXT_KEYS.flatMap((textKey) => [
      { text: textKey, surface: surfaceKey, ratio: contrastRatio(theme.colors[textKey], flat) },
      { text: textKey, surface: `${surfaceKey} under the pool`, ratio: contrastRatio(theme.colors[textKey], washOn(peak, flat)) },
    ]);
  });
}

const ROOT = 'html[data-silver-look]';
const SURFACES = ['body', '.bg-dark-bg', '.bg-dark-bgSecondary', '.bg-dark-bgTertiary'].map((surface) => `${ROOT} ${surface}`).join(',');

const BUTTON = `${ROOT} [data-ui=button]:not(.btn-ghost,.bg-transparent)`;
const KNOB = `${ROOT} .knob-body svg`;
const FIELD = `${ROOT} :is(input:not([type]),input[type=text],input[type=number],input[type=search],textarea,[data-ui=select])`;
const PANEL = `${ROOT} :is(.bg-dark-bgSecondary,.bg-dark-bgTertiary):is(.border,.border-b,.border-t,.border-l,.border-r):not(button,input,textarea,[data-ui])`;

/**
 * The 303 hardware on the shared controls, one layer for the whole app: Button is a key, Toggle a key in a slot
 * with its lamp, Knob a cap on a skirt with a pointer, CustomSelect and text fields a display window, and a
 * bordered panel or toolbar a moulded step. Paint only: no filter, no transition, nothing on the knob's hot path.
 */
function controlCss(night: boolean): string {
  const wash = (alpha: number): string => `rgb(var(--hwl-wash-rgb)/${alpha})`;
  const key = night ? NIGHT_KEY : SILVER_KEY;
  const keyDown = night ? NIGHT_KEY_DOWN : SILVER_KEY_DOWN;
  const ink = night ? 'var(--hwl-ink)' : '#232126';
  const lit = night ? NIGHT_DISPLAY : '#c81e16';
  // The thumb is a small key: the same face, with the edge only (a full key's cast shadow would leave the slot).
  const face = key.split(';').filter((part) => !part.startsWith('box-shadow')).map((part) => `${part}!important`).join(';');
  const slot = night ? `background-color:#000!important;border-color:#000!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.9),1px 1px 1.5px ${wash(0.3)}` : 'background-color:#38383b!important;border-color:#121214!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.6),0 1px 0 #f7f5fa';
  const window_ = night
    ? `color:${NIGHT_DISPLAY};background-color:#170807;background-image:linear-gradient(180deg,#0c0403 0,#170807 7px);border:1px solid #000;box-shadow:inset 2px 3px 4px rgba(0,0,0,.7),1px 1px 2px ${wash(0.32)};transform:none`
    : 'color:#121214;background-color:#bcc4ba;background-image:linear-gradient(180deg,#a3aba2 0,#bcc4ba 7px);border:1px solid #1c1c20;box-shadow:inset 2px 3px 4px rgba(0,0,0,.45),0 1px 0 #f7f5fa,0 -1px 0 #8f8c93;transform:none';
  const step = night
    ? `border-color:#000;box-shadow:inset 0 1px 0 ${wash(0.3)},inset 1px 0 0 ${wash(0.16)},inset 0 -1px 0 #000`
    : 'border-color:#85787d;box-shadow:inset 0 1px 0 #fff,inset 1px 0 0 rgba(240,239,244,.8),inset 0 -1px 0 rgba(52,44,88,.25),inset -1px 0 0 rgba(52,44,88,.16)';
  const skirt = night
    ? `radial-gradient(circle closest-side,#0a0a0d 55%,#17171c 80%,${wash(0.3)} 92%,transparent 94%)`
    : 'radial-gradient(circle closest-side,#34343a 55%,#55555b 72%,#85858b 88%,#96969c 92%,transparent 94%)';
  return `${BUTTON}{${key};color:${ink};transition:none}
${BUTTON}:is([aria-pressed=true],[aria-selected=true],[aria-checked=true],.btn-primary,.bg-accent-primary){--color-text:${lit};color:${lit};${keyDown}}
${BUTTON}:disabled{opacity:.55}
${FIELD}{${window_}}
${ROOT} .toggle-switch{${slot}}
${ROOT} .toggle-thumb{${face};box-shadow:inset 1px 1px 0 ${night ? wash(0.7) : '#fff'},inset 0 -1px 0 ${night ? '#000' : '#b2b2b6'},0 0 0 1px ${night ? '#000' : '#0e0e10'}!important}
${ROOT} .toggle-on{background-color:${night ? '#e0281c' : '#c2271f'}!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.5),0 0 6px 1px rgba(244,85,79,.55)}
${KNOB}{border-radius:50%;background:${skirt};box-shadow:${night ? '3px 4px 5px rgba(0,0,0,.8)' : '2px 3px 4px rgba(10,8,16,.45)'}}
${KNOB} path:first-of-type{stroke:${night ? wash(0.22) : 'rgba(18,18,20,.5)'}}
${KNOB} circle{fill:${night ? '#131317' : 'url(#db303-cap)'};stroke:${night ? wash(0.6) : '#77787a'}}
${KNOB} line{stroke:${night ? 'var(--hwl-ink)' : '#121214'}}
${PANEL}{${step}}`;
}

function lookCss(theme: Theme, rig: LightRig | null): string {
  const vars = Object.entries(theme.colors)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([key, value]) => `--color-${kebab(key)}:${value}!important`);
  // background-image only: each surface keeps its own background-color, so hover and active fills still work.
  const metal = rig
    ? `background-image:${NIGHT_POOL},${NIGHT_UNLIT},${NIGHT_FLAKE_VEIL_LAYER},${FLAKE_IMAGE};background-size:auto,auto,auto,160px 160px;background-attachment:fixed,fixed,scroll,scroll`
    : `background-image:${FLAKE_IMAGE},${SILVER_POOL},${SILVER_SHADE};background-size:160px 160px,auto,auto;background-attachment:scroll,fixed,fixed`;
  return `${ROOT}{${vars.join(';')};--color-tracker-cursor:${theme.colors.playbackCursor}!important;color-scheme:${rig ? 'dark' : 'light'}!important;${rig ? Object.entries(rig).map(([name, value]) => `${name}:${value}`).join(';') : ''}}
${SURFACES}{${metal}}
${controlCss(rig !== null)}`;
}

let current: Theme = silverTheme('day');
let currentLight: SilverLight = 'day';
let style: HTMLStyleElement | null = null;

/** The lamp colour of the instrument-colour night: the selected instrument's colour, null (neutral) without one. */
function instrumentLamp(): string | null {
  const { instruments, currentInstrumentId } = useInstrumentStore.getState();
  const inst = instruments.find((candidate) => candidate.id === currentInstrumentId);
  return inst ? instrumentColor(inst, silverTheme('night'))[0] : null;
}

export function applySilverLook(light: SilverLight): void {
  if (!style) return;
  currentLight = light;
  const color = light === 'colour' ? instrumentLamp() : null;
  current = silverTheme(light, color);
  style.textContent = lookCss(current, light === 'day' ? null : lightRig(color));
  style.disabled = false;
  document.documentElement.setAttribute('data-silver-look', light);
  // A new id per light and lamp: the pattern grid and the other canvas painters repaint on a theme id change.
  useThemeStore.setState({ currentThemeId: current.id });
}

const LABELS: Record<SilverLight, string> = { day: 'Day', night: 'Night', colour: 'Night with instrument colour' };

const PanelLight: React.FC<{ initial: SilverLight }> = ({ initial }) => {
  const [light, setLight] = useState(initial);
  useEffect(() => applySilverLook(light), [light]);
  return (
    <>
    {/* The knob cap gradient (url(#db303-cap)) lives in the 303 drawing's own defs. */}
    <Db303SilverDefs />
    <div className="fixed bottom-2 right-2 z-[99999] flex items-center gap-1 rounded border border-dark-border bg-dark-bgSecondary p-1">
      <span className="px-1 text-[10px] text-text-secondary">Panel light</span>
      {SILVER_LIGHTS.map((option) => (
        <Button key={option} size="sm" variant={option === light ? 'primary' : 'default'} aria-pressed={option === light} onClick={() => setLight(option)}>
          {LABELS[option]}
        </Button>
      ))}
    </div>
    </>
  );
};

export function startSilverLook(initial: SilverLight): void {
  if (style) return;
  const memory = new Map<string, string>();
  useThemeStore.persist.setOptions({ storage: createJSONStorage(() => ({ getItem: (name) => memory.get(name) ?? null, setItem: (name, value) => void memory.set(name, value), removeItem: (name) => void memory.delete(name) })) });
  const real = useThemeStore.getState().getCurrentTheme;
  useThemeStore.setState({ getCurrentTheme: () => (useThemeStore.getState().currentThemeId.startsWith(SILVER_THEME_ID) ? current : real()) });
  style = document.head.appendChild(document.createElement('style'));
  // A real theme picked in Settings shows as itself until a Panel light button is pressed again.
  useThemeStore.subscribe((state) => {
    const on = state.currentThemeId.startsWith(SILVER_THEME_ID);
    if (style) style.disabled = !on;
    document.documentElement.toggleAttribute('data-silver-look', on);
  });
  useInstrumentStore.subscribe((state, previous) => {
    if (currentLight === 'colour' && state.currentInstrumentId !== previous.currentInstrumentId && instrumentLamp() !== null) applySilverLook('colour');
  });
  createRoot(document.body.appendChild(document.createElement('div'))).render(<PanelLight initial={initial} />);
}

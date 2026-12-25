/**
 * Theme fit check: measure every retro look for controls that do not sit exactly in their box.
 *
 *   nice -n 19 npx tsx tools/theme-fit-check.ts                 run the cells not yet recorded
 *   nice -n 19 npx tsx tools/theme-fit-check.ts --only famicom  re-run one look (registry platform slug, or a theme id)
 *   nice -n 19 npx tsx tools/theme-fit-check.ts --force         re-run everything (with --only: that look only, the other looks keep their result)
 *   ... --shots <dir>   also save one picture per look (tracker with the instrument editor, 1440 wide)
 *   ... --probe <view>  with --only: show one view (a name of VIEWS, or a ModalId) in that look and print its faults;
 *                       --width <px>, --click "<button text>" (press a button first, for a dialog behind a dialog)
 *
 * Opens http://localhost:5174/?quiet (npm run dev must run) in a headless Chrome of its own: own temporary
 * profile, muted, one page, and the MCP relay socket (port 4003) refused so the owner's tab keeps the relay.
 * Result per look in test-data/theme-fit-check.json, written after every look and view, so a stopped run resumes.
 *
 * Fault kinds:
 *   outside   a control reaches outside its parent's inner box
 *   overlap   two sibling controls overlap
 *   text      text wider or taller than its box (cut-off text with an ellipsis is not counted)
 *   thumb     a switch thumb whose gap to the slot differs between top, bottom and outer end, or is no whole pixel
 *   bevel     a control with four border sides of different thickness
 *   halfpixel a control edge that is no whole pixel
 *   cut       a control cut off by an ancestor with overflow hidden
 *   heights   buttons of different height in one row
 *   sideways  the content of a dialog is wider than the dialog (a sideways scrollbar, or a cut edge)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer, { type Page } from 'puppeteer-core';

const CHROME = process.env.CHROME_PATH ?? `${os.homedir()}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`;
const URL = 'http://localhost:5174/?quiet';
const OUT = path.resolve('test-data/theme-fit-check.json');
const WIDTHS = [1440, 1024] as const;
/** View name -> how to show it. `user` views always show the user's theme, so card looks skip them. */
interface View { id: string; modal?: string; main?: string; fileBrowser?: boolean; user?: boolean; knobs?: boolean; mixer?: boolean; click?: string }
const VIEWS: ReadonlyArray<View> = [
  { id: 'tracker' },
  { id: 'tracker-synth-open', knobs: true },
  { id: 'mixer', mixer: true },
  { id: 'instrument-editor', modal: 'instruments' },
  { id: 'master-effects', modal: 'masterFx' },
  { id: 'settings', modal: 'settings' },
  { id: 'song-metadata', modal: 'songMetadata' },
  { id: 'cover-designer', modal: 'songMetadata', click: 'Design Cover' },
  { id: 'export', modal: 'export' },
  { id: 'file-dialog', fileBrowser: true },
  { id: 'dj', main: 'dj', user: true },
  { id: 'pads', main: 'drumpad', user: true },
];

export interface Fault { kind: string; what: string; detail: string }
interface Cell { count: number; byKind: Record<string, number>; faults: Fault[] }
type Result = Record<string, { treatments: string; cells: Record<string, Cell> }>;

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const only = arg('--only');
const shots = arg('--shots');
const probe = arg('--probe');
const force = process.argv.includes('--force');

/** Runs in the page. Returns every fault of the kinds in the file header for what is on screen now. */
function measure(): Fault[] {
  const faults: Fault[] = [];
  const CONTROL = 'button, [role="button"], input:not([type="hidden"]), select, textarea, [data-ui="button"], [data-ui="select"], .knob-container, .toggle-container, .switch3way-container';
  const name = (el: Element): string => {
    const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean).slice(0, 3).join('.') : '';
    const text = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 24);
    const host = el.closest('[data-testid], [role="dialog"], [data-ui], section, header, nav');
    const where = host && host !== el ? `${host.getAttribute('data-testid') ?? host.getAttribute('data-ui') ?? host.tagName.toLowerCase()} > ` : '';
    return `${where}${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${text ? ` "${text}"` : ''}`;
  };
  const add = (kind: string, el: Element, detail: string) => faults.push({ kind, what: name(el), detail });
  const shown = (el: Element): DOMRect | null => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return null;
    // Also hidden: any ancestor at opacity 0 (the collapsed synth panel keeps its content in the page that way).
    return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ? r : null;
  };
  /** Under a fixed layer (a dialog over the tracker): not seen, and measured already in the view without the dialog. */
  const covered = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!top || el.contains(top) || top.contains(el)) return false;
    for (let a: Element | null = top; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).position === 'fixed') return !a.contains(el);
    return false;
  };
  const whole = (n: number) => Math.abs(n - Math.round(n)) < 0.02;
  const px = (v: string) => parseFloat(v) || 0;
  const controls = [...document.querySelectorAll(CONTROL)].filter((el) => shown(el) && !covered(el));

  for (const el of controls) {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    const flow = s.position !== 'absolute' && s.position !== 'fixed';
    const parent = el.parentElement;
    if (!whole(r.left) || !whole(r.top) || !whole(r.width) || !whole(r.height)) add('halfpixel', el, `${r.left.toFixed(2)},${r.top.toFixed(2)} ${r.width.toFixed(2)}x${r.height.toFixed(2)}`);
    const b = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map(px);
    if (b.every((w) => w > 0) && new Set(b).size > 1) add('bevel', el, b.join(' '));
    if (parent && s.position !== 'fixed') {
      const ps = getComputedStyle(parent);
      const pr = parent.getBoundingClientRect();
      const scrolls = (v: string) => v === 'auto' || v === 'scroll';
      if (flow && !scrolls(ps.overflowX) && !scrolls(ps.overflowY) && ps.display !== 'contents' && ps.display !== 'inline') {
        const out = [pr.left + px(ps.borderLeftWidth) - r.left, r.right - (pr.right - px(ps.borderRightWidth)), pr.top + px(ps.borderTopWidth) - r.top, r.bottom - (pr.bottom - px(ps.borderBottomWidth))];
        const worst = Math.max(...out);
        if (worst > 0.5) add('outside', el, `${worst.toFixed(1)}px past ${name(parent).slice(0, 40)}`);
      }
      // Cut: an ancestor that hides overflow and does not scroll crops this control.
      let escapes = s.position === 'absolute';
      for (let a: Element | null = parent; a && a !== document.body; a = a.parentElement) {
        const as = getComputedStyle(a);
        // An absolutely placed box is clipped only from its containing block upward.
        if (escapes && as.position === 'static' && as.transform === 'none') continue;
        escapes = as.position === 'absolute';
        // A fixed layer is clipped by the window only, never by what it sits in.
        if (as.overflowX !== 'hidden' && as.overflowX !== 'clip' && as.overflowY !== 'hidden' && as.overflowY !== 'clip') { if (scrolls(as.overflowX) || scrolls(as.overflowY) || as.position === 'fixed') break; continue; }
        const ar = a.getBoundingClientRect();
        // Wholly outside the clip: scrolled away, nobody sees a cut control.
        if (r.right <= ar.left + 0.5 || r.left >= ar.right - 0.5 || r.bottom <= ar.top + 0.5 || r.top >= ar.bottom - 0.5) break;
        const cutX = (as.overflowX === 'hidden' || as.overflowX === 'clip') ? Math.max(ar.left - r.left, r.right - ar.right) : 0;
        const cutY = (as.overflowY === 'hidden' || as.overflowY === 'clip') ? Math.max(ar.top - r.top, r.bottom - ar.bottom) : 0;
        // The channel header strip scrolls sideways with the pattern: its last column is cut by design.
        if (cutX > cutY && el.closest('[data-channel-header]')) break;
        if (Math.max(cutX, cutY) > 0.5) { add('cut', el, `${Math.max(cutX, cutY).toFixed(1)}px by ${name(a).slice(0, 40)}`); break; }
        if (as.position === 'fixed') break;
      }
    }
    // Text: the glyphs of this control's own text against its box.
    if (s.textOverflow !== 'ellipsis') {
      // Buttons and select boxes: everything inside (text, icon, arrow). Other controls: their own text only.
      const whole = el.matches('button, [data-ui="button"], [data-ui="select"]') && !el.querySelector('div, p, img, canvas, table');
      // A label that ends in an ellipsis inside the control is cut on purpose: only what scrolls past the box counts.
      if (whole && [...el.querySelectorAll('*')].some((c) => getComputedStyle(c).textOverflow === 'ellipsis')) {
        if (el.scrollWidth - el.clientWidth > 0.5) add('text', el, `${el.scrollWidth - el.clientWidth}px wider`);
        continue;
      }
      for (const node of whole ? [el] : [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent?.trim())) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const t = range.getBoundingClientRect();
        const over = Math.max(r.left - t.left, t.right - r.right);
        if (t.width > 0 && over > 0.5) add('text', el, `${over.toFixed(1)}px wider`);
      }
    }
  }

  // Labels of knobs and switches: wider than their box means they run onto the neighbour.
  for (const el of document.querySelectorAll('.knob-label, .toggle-label, .switch3way-label, .knob-value')) {
    if (!shown(el) || !el.parentElement) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const t = range.getBoundingClientRect();
    const p = el.parentElement.getBoundingClientRect();
    const over = Math.max(p.left - t.left, t.right - p.right);
    if (over > 0.5) add('text', el, `${over.toFixed(1)}px wider than its control`);
  }

  // Siblings: overlap, and buttons of different height in one row.
  const byParent = new Map<Element, Element[]>();
  for (const el of controls) {
    const pos = getComputedStyle(el).position;
    if (!el.parentElement || pos === 'absolute' || pos === 'fixed') continue;
    byParent.set(el.parentElement, [...(byParent.get(el.parentElement) ?? []), el]);
  }
  for (const [parent, kids] of byParent) {
    const rects = kids.map((k) => k.getBoundingClientRect());
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const w = Math.min(rects[i].right, rects[j].right) - Math.max(rects[i].left, rects[j].left);
      const h = Math.min(rects[i].bottom, rects[j].bottom) - Math.max(rects[i].top, rects[j].top);
      if (w > 0.5 && h > 0.5) add('overlap', kids[i], `${w.toFixed(1)}x${h.toFixed(1)}px with ${name(kids[j]).slice(0, 40)}`);
    }
    const ps = getComputedStyle(parent);
    if (ps.display.includes('flex') && !ps.flexDirection.startsWith('column')) {
      const plain = kids.filter((k) => k.matches('button, [data-ui="button"], [data-ui="select"], select') && !k.matches('.toggle-switch') && !k.querySelector('div, p, img, canvas, table'));
      const row = plain.filter((k) => Math.abs(k.getBoundingClientRect().top - plain[0].getBoundingClientRect().top) < plain[0].getBoundingClientRect().height);
      const hs = [...new Set(row.map((k) => Math.round(k.getBoundingClientRect().height * 10) / 10))];
      if (hs.length > 1) add('heights', row[0], hs.join(' / '));
    }
  }

  // A control in a scrolling box counts as reachable above, so a dialog part wider than the dialog needs its own check.
  for (const dialog of document.querySelectorAll('[role="dialog"]')) for (const box of [dialog, ...dialog.querySelectorAll('div, section')]) {
    const s = getComputedStyle(box);
    const over = box.scrollWidth - box.clientWidth;
    if (over > 0 && s.overflowX !== 'visible' && s.textOverflow !== 'ellipsis' && shown(box) && !covered(box)) add('sideways', box, `${over}px wider than its box`);
  }

  // Switch: the thumb sits in its slot with one gap on top, bottom and the outer end.
  for (const slot of document.querySelectorAll('.toggle-switch')) {
    const thumb = slot.querySelector('.toggle-thumb');
    if (!shown(slot) || !thumb || !shown(thumb)) continue;
    const s = getComputedStyle(slot);
    const r = slot.getBoundingClientRect();
    const t = thumb.getBoundingClientRect();
    const top = t.top - (r.top + px(s.borderTopWidth));
    const bottom = r.bottom - px(s.borderBottomWidth) - t.bottom;
    const end = slot.classList.contains('toggle-on') ? r.right - px(s.borderRightWidth) - t.right : t.left - (r.left + px(s.borderLeftWidth));
    const gaps = [top, bottom, end].map((g) => Math.round(g * 100) / 100);
    if (new Set(gaps).size > 1 || !gaps.every(whole) || gaps[0] < 1) add('thumb', slot, `${slot.classList.contains('toggle-on') ? 'on' : 'off'} ${Math.round(r.width)}x${Math.round(r.height)} top ${gaps[0]} bottom ${gaps[1]} outer end ${gaps[2]}`);
  }
  return faults;
}

async function main(): Promise<void> {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-fit-'));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: profile, args: ['--mute-audio', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars'] });
  try {
    const page: Page = (await browser.pages())[0] ?? await browser.newPage();
    // The MCP relay serves one tab: this page must never take it from the owner's browser.
    await page.evaluateOnNewDocument(() => {
      const Real = window.WebSocket;
      window.WebSocket = new Proxy(Real, { construct: (target, args: [string | URL, (string | string[])?]) => new target(String(args[0]).includes(':4003') ? 'ws://127.0.0.1:9/' : args[0], args[1]) });
    });
    // tsx wraps named functions in __name(); the page has no such helper.
    await page.evaluateOnNewDocument('globalThis.__name = (f) => f');
    await page.setViewport({ width: WIDTHS[0], height: 900, deviceScaleFactor: 1 });
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForSelector('button', { timeout: 120000 });
    await new Promise((r) => setTimeout(r, 4000));

    const looks = await page.evaluate(async () => {
      const imp = (p: string) => import(/* @vite-ignore */ p) as Promise<Record<string, unknown>>;
      const ft = await imp('/src/stores/formatTheme.ts') as { formatThemeRegistry: { formats: Record<string, { platform?: string }>; platforms: Record<string, { layers?: { treatments?: string[] } }> } };
      const out: { id: string; key: string; treatments: string }[] = [];
      for (const [key, f] of Object.entries(ft.formatThemeRegistry.formats)) {
        if (!f.platform || out.some((o) => o.id === f.platform)) continue;
        out.push({ id: f.platform, key, treatments: (ft.formatThemeRegistry.platforms[f.platform]?.layers?.treatments ?? []).join(' ') });
      }
      return out;
    });
    const all = [{ id: 'modern', key: '', treatments: '(user theme)' }, { id: 'hardcore-wb13', key: '', treatments: '(user theme)' }, ...looks];
    const todo = only ? all.filter((l) => l.id === only) : all;
    if (!todo.length) throw new Error(`No look "${only}". Known: ${all.map((l) => l.id).join(', ')}`);

    const result: Result = (!force || only) && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) as Result : {};
    const save = () => fs.writeFileSync(OUT, `${JSON.stringify(result, null, 1)}\n`);

    const setLook = (look: { id: string; key: string }) => page.evaluate(async (l) => {
      const { useThemeStore } = await (import(/* @vite-ignore */ '/src/stores/useThemeStore.ts') as Promise<{ useThemeStore: { getState: () => { setTheme: (id: string) => void; setFormatThemeChoice: (c: string) => void } } }>);
      const s = useThemeStore.getState();
      s.setTheme(l.key ? 'modern' : l.id);
      s.setFormatThemeChoice(l.key || 'off');
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
      await new Promise((r) => setTimeout(r, 120));
    }, look);
    const setView = (view: Omit<View, 'id'>) => page.evaluate(async (v) => {
      const { useUIStore } = await (import(/* @vite-ignore */ '/src/stores/useUIStore.ts') as Promise<{ useUIStore: { getState: () => { closeModal: () => void; openModal: (id: string) => void; setActiveView: (v: string) => void; setShowFileBrowser: (b: boolean) => void; setKnobPanelCollapsed: (b: boolean) => void } } }>);
      const { useMixerStore } = await (import(/* @vite-ignore */ '/src/stores/useMixerStore.ts') as Promise<{ useMixerStore: { getState: () => { domPanelVisible: boolean; toggleDomPanel: () => void } } }>);
      const { useInstrumentStore } = await (import(/* @vite-ignore */ '/src/stores/useInstrumentStore.ts') as Promise<{ useInstrumentStore: { getState: () => { instruments: unknown[]; createInstrument: (c: { synthType: string; name: string }) => number } } }>);
      // The fresh profile has no instrument: the synth panel and the instrument editor would show nothing.
      if (!useInstrumentStore.getState().instruments.length) useInstrumentStore.getState().createInstrument({ synthType: 'TB303', name: 'Fit check' });
      const s = useUIStore.getState();
      s.closeModal();
      s.setShowFileBrowser(!!v.fileBrowser);
      s.setActiveView(v.main ?? 'tracker');
      s.setKnobPanelCollapsed(!v.knobs);
      if (useMixerStore.getState().domPanelVisible !== !!v.mixer) useMixerStore.getState().toggleDomPanel();
      if (v.modal) s.openModal(v.modal);
      await new Promise((r) => setTimeout(r, 900));
      if (v.click) {
        [...document.querySelectorAll('button')].reverse().find((b) => b.textContent?.trim() === v.click)?.click();
        await new Promise((r) => setTimeout(r, 3000));
      }
    }, view);

    if (probe) {
      const width = Number(arg('--width') ?? WIDTHS[0]);
      await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
      await setView(VIEWS.find((v) => v.id === probe) ?? { modal: probe });
      await setLook(todo[0]);
      const js = arg('--eval');
      if (js) { console.log(JSON.stringify(await page.evaluate(js), null, 1)); return; }
      const click = arg('--click');
      if (click) {
        await page.evaluate((text) => { [...document.querySelectorAll('button')].reverse().find((b) => b.textContent?.trim() === text)?.click(); }, click);
        await new Promise((r) => setTimeout(r, 1500));
      }
      const faults = await page.evaluate(measure);
      console.log(JSON.stringify(faults, null, 1));
      if (shots) await page.screenshot({ path: path.join(shots, `${todo[0].id}-${probe}.png`) as `${string}.png` });
      return;
    }

    for (const width of WIDTHS) {
      await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
      for (const view of VIEWS) {
        const cellId = `${view.id}@${width}`;
        const pending = todo.filter((l) => (!view.user || !l.key) && (only || force || !result[l.id]?.cells[cellId]));
        if (!pending.length) continue;
        await setView(view);
        for (const look of pending) {
          let faults: Fault[];
          try {
            await setLook(look);
            faults = await page.evaluate(measure);
          } catch {
            // The dev server reloaded the page (a source file changed): show the view again and measure once more.
            await page.waitForSelector('button', { timeout: 120000 });
            await new Promise((r) => setTimeout(r, 4000));
            await setView(view);
            await setLook(look);
            faults = await page.evaluate(measure);
          }
          const byKind: Record<string, number> = {};
          for (const f of faults) byKind[f.kind] = (byKind[f.kind] ?? 0) + 1;
          result[look.id] ??= { treatments: look.treatments, cells: {} };
          result[look.id].cells[cellId] = { count: faults.length, byKind, faults: [...faults.filter((f) => f.kind !== 'halfpixel'), ...faults.filter((f) => f.kind === 'halfpixel')].slice(0, 60) };
          if (shots && width === WIDTHS[0] && view.id === 'instrument-editor') await page.screenshot({ path: path.join(shots, `${look.id}.png`) as `${string}.png` });
        }
        save();
        console.log(`${cellId}: ${pending.length} looks`);
      }
    }
    const total: Record<string, number> = {};
    for (const look of Object.values(result)) for (const cell of Object.values(look.cells)) for (const [k, n] of Object.entries(cell.byKind)) total[k] = (total[k] ?? 0) + n;
    console.log('faults by kind:', JSON.stringify(total), 'sum', Object.values(total).reduce((a, b) => a + b, 0));
  } finally {
    await browser.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

void main().catch((e: unknown) => { console.error(e); process.exit(1); });

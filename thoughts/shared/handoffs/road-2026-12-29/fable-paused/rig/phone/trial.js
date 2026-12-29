// Runs in the page. Re-lays the instrument editor for a trial picture: DOM and CSS only, nothing in the repository.
window.applyEditorTrial = (layout) => {
  const css = document.createElement('style');
  css.textContent = `
  .synth-editor-header [data-lamp-tile], .synth-editor-header .flex-1.min-w-\\[180px\\] { display:none !important; }
  .synth-editor-header button[title*="Live Mode"], .synth-editor-header span:has(> .toggle-container), .synth-editor-header button[title*="Bake"], .synth-editor-header button[title="Show help"] { display:none !important; }
  .synth-editor-header { padding:4px 4px !important; border-bottom:1px solid var(--color-border) !important; }
  .synth-editor-header > div, .synth-editor-header > div > div { gap:4px !important; flex-wrap:nowrap !important; width:100%; max-width:100% !important; }
  .synth-editor-header .relative { flex:1 1 0; min-width:0; }
  .synth-editor-header .flex-shrink-0 { flex:1 1 100% !important; }
  .synth-editor-header .relative > button { width:100%; justify-content:flex-start !important; min-height:44px; padding:0 10px !important; }
  .synth-editor-header .relative > button > span { font-size:11px !important; flex:1; text-align:left; }
  .synth-editor-header .relative > button::before { content:'Preset'; color:var(--color-text-muted); font-size:11px; margin-right:2px; }
  .synth-editor-header .relative > button > svg:first-child { display:none; }
  section[aria-label^="Macros"] { display:none !important; }
  div:has(> section[aria-label^="Macros"]) { display:none !important; }
  .synth-editor-viz-header { display:none !important; }
  [data-trial-hidden] { display:none !important; }
  /* quiet surfaces: a section is not a box in a box */
  [data-trial-card] { border:0 !important; background:transparent !important; box-shadow:none !important; padding:0 !important; margin:0 !important; }
  [data-trial-card]:empty, [data-trial-card]:not(:has(*:not(:empty))) { display:none !important; }
  [data-trial-content] { padding:12px 12px 24px !important; gap:12px !important; }
  /* knobs in even columns that fill the width */
  [data-trial-content] :is(div):has(> .knob-container:nth-child(3)):not(:has(> :not(.knob-container))) { display:grid !important; grid-template-columns:repeat(4,minmax(0,1fr)) !important; gap:12px 4px !important; justify-items:center; width:100%; }
  [data-trial-content] .knob-container { width:100% !important; min-width:0 !important; }
  .trial-preset { padding:4px; border-bottom:1px solid var(--color-border); background:var(--color-bg-secondary); }
  .trial-preset button { width:100%; min-height:44px; display:flex; align-items:center; gap:8px; padding:0 12px; border-radius:4px; border:1px solid var(--color-border-light); background:var(--color-bg-tertiary); color:var(--color-text); font-size:11px; }
  .trial-preset small { color:var(--color-text-muted); font-size:11px; } .trial-preset b { flex:1; text-align:left; font-weight:400; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .trial-preset i { font-style:normal; color:var(--color-text-muted); }
  .trial-strip { position:sticky; top:0; z-index:15; display:flex; gap:4px; overflow-x:auto; padding:4px; background:var(--color-bg); border-bottom:1px solid var(--color-border); scrollbar-width:none; }
  .trial-tab { flex:0 0 auto; min-height:44px; padding:0 12px; border-radius:4px; border:1px solid transparent; font-size:11px; color:var(--color-text-secondary); background:transparent; white-space:nowrap; }
  .trial-tab[aria-selected=true] { background:var(--color-bg-tertiary); border-color:var(--color-border-light); color:var(--color-accent); }
  .trial-pager { position:sticky; top:0; z-index:15; display:flex; align-items:center; gap:4px; padding:4px; background:var(--color-bg); border-bottom:1px solid var(--color-border); }
  .trial-pager button { min-width:44px; min-height:44px; color:var(--color-text-secondary); font-size:18px; background:transparent; border:0; }
  .trial-pager .name { flex:1; text-align:center; font-size:11px; color:var(--color-text); }
  .trial-pager .dots { display:flex; gap:4px; justify-content:center; margin-top:4px; }
  .trial-pager .dots i { width:5px; height:5px; border-radius:50%; background:var(--color-border-light); }
  .trial-pager .dots i.on { background:var(--color-accent); }
  .trial-bottom { position:fixed; left:0; right:0; bottom:var(--mobile-tab-bar-height); z-index:99995; display:grid; grid-template-columns:1.7fr 0.7fr 1.25fr 0.8fr; gap:4px; padding:4px; background:var(--color-bg-secondary); border-top:1px solid var(--color-border); }
  .trial-bottom button { min-height:44px; min-width:0; border-radius:4px; border:1px solid var(--color-border-light); background:var(--color-bg-tertiary); color:var(--color-text); font-size:11px; padding:0 8px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .trial-bottom button small { color:var(--color-text-muted); font-size:11px; margin-right:4px; }
  ${layout === 'b' ? '.synth-editor-header { display:none !important; } [data-trial-content] { padding-bottom:80px !important; }' : ''}
  `;
  document.head.appendChild(css);
  const root = document.querySelector('[data-phone-sections-root]');
  // the Test Keyboard bar of the editor: in B it is in the bottom tool bar
  const kb = [...document.querySelectorAll('button')].find((b) => /Test Keyboard/.test(b.textContent));
  if (layout === 'b' && kb) kb.parentElement.setAttribute('data-trial-hidden', '');
  // sections: the editor's own strip, or the cards of a one-page editor
  let titles = [];
  const strip = root.querySelector('[data-phone-section-strip]');
  if (strip) { titles = [...strip.querySelectorAll('[role=tab]')].map((t) => t.textContent.trim()); strip.setAttribute('data-trial-hidden', ''); }
  else {
    const content = root.querySelector('.synth-editor-container > div:last-child > div') || root.querySelector('.synth-editor-content');
    if (content) {
      content.setAttribute('data-trial-content', '');
      const groups = [];
      for (const card of [...content.children]) {
        const leaf = [...card.querySelectorAll('*')].find((e) => !e.children.length && e.textContent.trim().length > 1 && e.textContent.trim().length < 18);
        const t = leaf ? leaf.textContent.trim() : '';
        const titled = /^[A-Z0-9 &/-]{2,}$/.test(t) && !card.querySelector(':scope > canvas');
        if (titled || !groups.length) groups.push({ title: titled ? t : 'Sound', cards: [card] }); else groups.at(-1).cards.push(card);
      }
      titles = groups.map((g) => g.title.charAt(0) + g.title.slice(1).toLowerCase());
      groups.forEach((g, i) => g.cards.forEach((c) => { c.setAttribute('data-trial-card', ''); if (i > 1) c.setAttribute('data-trial-hidden', ''); }));
      if (groups[0]) groups[0].cards.forEach((c) => c.removeAttribute('data-trial-hidden'));
      if (groups[1] && groups[0].cards.length === 1 && groups[0].title === 'Mode') titles.splice(0, 2, groups[1].title.charAt(0) + groups[1].title.slice(1).toLowerCase() + '');
    }
  }
  const scroller = root.querySelector('[data-trial-content]')?.parentElement || root.querySelector('.synth-editor-container');
  root.querySelectorAll('[data-phone-section]').forEach((c) => c.setAttribute('data-trial-card', ''));
  root.querySelectorAll('.synth-controls-flow, .synth-editor-content, [data-editor-sections]').forEach((c) => c.setAttribute('data-trial-content', ''));
  const all = [...titles, 'Modulators', 'Scope'];
  const host = root.querySelector('.synth-editor-header');
  if (layout === 'a') {
    const name = host.querySelector('.relative > button span')?.textContent || 'Init';
    host.style.setProperty('display', 'none', 'important');
    const row = document.createElement('div'); row.className = 'trial-preset';
    row.innerHTML = `<button><small>Preset</small><b>${name}</b><i>▾</i></button>`;
    host.insertAdjacentElement('afterend', row);
  }
  root.querySelectorAll('[data-trial-card]').forEach((c) => { if (!c.textContent.trim()) c.setAttribute('data-trial-hidden', ''); });
  let nav;
  if (layout === 'a') {
    nav = document.createElement('div'); nav.className = 'trial-strip'; nav.setAttribute('role', 'tablist');
    all.forEach((t, i) => { const b = document.createElement('button'); b.className = 'trial-tab'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(i === 0)); b.textContent = t; nav.appendChild(b); });
  } else {
    nav = document.createElement('div'); nav.className = 'trial-pager';
    nav.innerHTML = `<button aria-label="Section before">‹</button><div class="name">${all[0]} <span style="color:var(--color-text-muted);font-family:var(--font-mono,monospace)">1/${all.length}</span><div class="dots">${all.map((_, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</div></div><button aria-label="Section after">›</button>`;
  }
  host.insertAdjacentElement('afterend', nav);
  if (layout === 'b') {
    const preset = host.querySelector('.relative > button span')?.textContent || 'Init';
    const bar = document.createElement('div'); bar.className = 'trial-bottom';
    bar.innerHTML = `<button style="text-align:left"><small>Preset</small>${preset}</button><button>Keys</button><button>Modulators</button><button>Scope</button>`;
    document.body.appendChild(bar);
  }
  return { titles: all, firstControlTop: (() => { const k = root.querySelector('[data-trial-content] .knob-container, [data-trial-content] button, [data-faceplate-frame]'); return k ? Math.round(k.getBoundingClientRect().top) : null; })() };
};

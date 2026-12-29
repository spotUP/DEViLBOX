// Runs in the page. Draws trial screens of the phone effects view over the real one: real tokens, real chain data, no repository code.
window.fxTrial = (screen, data) => {
  document.querySelectorAll('.fxt,.fxt-style').forEach((e) => e.remove());
  const st = document.createElement('style'); st.className = 'fxt-style';
  st.textContent = `
  .fxt { position:fixed; inset:0; z-index:100000; display:flex; flex-direction:column; background:var(--color-bg); color:var(--color-text); font-family:Inter,system-ui,sans-serif; font-size:11px; }
  .fxt button { font:inherit; color:inherit; }
  .fxt .bar { flex:none; display:flex; align-items:center; gap:4px; padding:4px; background:var(--color-bg-secondary); border-bottom:1px solid var(--color-border); }
  .fxt .btn { min-height:44px; min-width:44px; padding:0 12px; border-radius:4px; border:1px solid var(--color-border-light); background:var(--color-bg-tertiary); display:inline-flex; align-items:center; justify-content:center; gap:6px; white-space:nowrap; }
  .fxt .ghost { border-color:transparent; background:transparent; color:var(--color-text-secondary); }
  .fxt .primary { background:var(--color-accent); border-color:var(--color-accent); color:var(--color-text-inverse); }
  .fxt .grow { flex:1; min-width:0; justify-content:flex-start; }
  .fxt .muted { color:var(--color-text-muted); }
  .fxt .mono { font-family:'JetBrains Mono',ui-monospace,monospace; }
  .fxt .clip { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
  .fxt .list { flex:1; min-height:0; overflow:hidden; }
  .fxt .row { display:flex; align-items:center; gap:4px; min-height:56px; padding:0 4px 0 12px; border-bottom:1px solid var(--color-border); position:relative; }
  .fxt .row.off .name, .fxt .row.off .n { color:var(--color-text-muted); }
  .fxt .n { width:18px; color:var(--color-text-muted); }
  .fxt .name { font-size:13px; }
  .fxt .mixbar { position:absolute; left:42px; right:108px; bottom:6px; height:2px; background:var(--color-border); border-radius:1px; }
  .fxt .mixbar i { display:block; height:100%; background:var(--color-accent); border-radius:1px; }
  .fxt .sw { width:44px; height:26px; border-radius:13px; border:1px solid var(--color-border-light); background:var(--color-bg-tertiary); position:relative; flex:none; margin:0 4px; }
  .fxt .sw::after { content:''; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; background:var(--color-text-muted); }
  .fxt .sw.on { background:var(--color-accent); border-color:var(--color-accent); } .fxt .sw.on::after { left:21px; background:var(--color-text-inverse); }
  .fxt .foot { flex:none; display:flex; gap:4px; padding:4px 4px calc(4px + env(safe-area-inset-bottom)); background:var(--color-bg-secondary); border-top:1px solid var(--color-border); }
  .fxt .tiles { flex:1; min-height:0; overflow:hidden; display:grid; grid-template-columns:1fr 1fr; gap:6px; padding:8px; align-content:start; }
  .fxt .tile { min-height:76px; border-radius:6px; border:1px solid var(--color-border); background:var(--color-bg-secondary); padding:8px; display:flex; flex-direction:column; gap:4px; position:relative; }
  .fxt .tile.off { opacity:.55; }
  .fxt .tile .top { display:flex; align-items:center; gap:6px; }
  .fxt .dot { width:8px; height:8px; border-radius:50%; background:var(--color-success); flex:none; } .fxt .off .dot { background:var(--color-text-muted); }
  .fxt .notice { flex:none; display:flex; align-items:center; gap:8px; padding:4px 4px 4px 12px; background:color-mix(in srgb, var(--color-warning) 14%, var(--color-bg)); border-bottom:1px solid color-mix(in srgb, var(--color-warning) 50%, transparent); color:var(--color-warning); }
  .fxt input { flex:1; min-width:0; height:44px; padding:0 12px; border-radius:4px; border:1px solid var(--color-border-light); background:var(--color-bg-tertiary); color:var(--color-text); font:inherit; }
  .fxt h4 { margin:0; padding:10px 12px 4px; font-size:11px; font-weight:500; color:var(--color-text-muted); }
  .fxt .pick { display:flex; align-items:center; gap:8px; min-height:48px; padding:0 12px; border-bottom:1px solid var(--color-border); width:100%; background:transparent; border-left:0; border-right:0; border-top:0; text-align:left; }
  .fxt .pick .name { flex:1; }`;
  document.head.appendChild(st);
  const el = document.createElement('div'); el.className = 'fxt';
  const chain = data.chain, on = data.masterOn !== false;
  const head = `
    <div class="bar"><button class="btn grow"><span class="muted">Applies to</span><span class="clip" style="flex:1;text-align:left">Master</span><span class="mono muted">${chain.length}</span><span class="muted">▾</span></button><button class="btn ghost" aria-label="Close">✕</button></div>
    ${on ? '' : '<div class="notice"><span style="flex:1">Master effects are off. Nothing below is heard.</span><button class="btn primary">Switch on</button></div>'}
    <div class="bar"><span class="sw ${on ? 'on' : ''}"></span><span class="${on ? '' : 'muted'}" style="width:22px">${on ? 'On' : 'Off'}</span><button class="btn grow"><span class="muted">Preset</span><span class="clip" style="flex:1;text-align:left">Chip Metal</span><span class="muted">▾</span></button><button class="btn ghost" aria-label="More">⋯</button></div>`;
  const sub = (fx) => `Mix <span class="mono">${fx.mix}%</span>${fx.to && fx.to !== 'All channels' ? ' · ' + fx.to : ''}`;
  if (screen === 'chainA' || screen === 'chainA-edit' || screen === 'off') {
    const edit = screen === 'chainA-edit';
    el.innerHTML = head.replace('data-x', '') + `<div class="list">${chain.map((fx, i) => `
      <div class="row ${fx.on ? '' : 'off'}"><span class="n mono">${i + 1}</span><div style="flex:1;min-width:0"><div class="name clip">${fx.name}</div><div class="muted clip">${sub(fx)}</div></div>
      ${edit ? `<button class="btn ghost" ${i === 0 ? 'style="opacity:.3"' : ''} aria-label="Move up">↑</button><button class="btn ghost" ${i === chain.length - 1 ? 'style="opacity:.3"' : ''} aria-label="Move down">↓</button><button class="btn ghost" style="color:var(--color-error)" aria-label="Remove">✕</button>`
        : `<span class="sw ${fx.on ? 'on' : ''}"></span><span class="muted" style="width:20px;text-align:center">›</span>`}
      ${edit ? '' : `<div class="mixbar"><i style="width:${fx.mix}%"></i></div>`}</div>`).join('')}</div>
      <div class="foot"><button class="btn primary" style="flex:1">+ Add effect</button><button class="btn" style="min-width:96px${edit ? ';border-color:var(--color-accent);color:var(--color-accent)' : ''}">${edit ? 'Done' : 'Reorder'}</button></div>`;
    if (screen === 'off') el.querySelectorAll('.row').forEach((r) => (r.style.opacity = '.5'));
  } else if (screen === 'chainB') {
    el.innerHTML = head + `<div class="tiles">${chain.map((fx, i) => `
      <div class="tile ${fx.on ? '' : 'off'}"><div class="top"><span class="mono muted">${i + 1}</span><span class="dot"></span><span style="flex:1"></span><span class="mono muted">${fx.mix}%</span></div>
      <div class="name" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.25">${fx.name}</div>
      <div style="position:absolute;left:8px;right:8px;bottom:6px;height:2px;background:var(--color-border)"><i style="display:block;height:100%;width:${fx.mix}%;background:var(--color-accent)"></i></div></div>`).join('')}
      <button class="tile" style="align-items:center;justify-content:center;border-style:dashed;color:var(--color-accent);font-size:13px">+ Add effect</button></div>
      <div class="foot"><span class="muted" style="flex:1;padding:0 8px;align-self:center">Tap opens an effect. Hold a tile to switch it off, move or remove it.</span></div>`;
  } else if (screen === 'add') {
    const groups = data.browser;
    el.innerHTML = `<div class="bar"><button class="btn ghost" aria-label="Back to the chain">←</button><span class="clip" style="flex:1;font-size:13px">Add to Master</span><button class="btn ghost" aria-label="Close">✕</button></div>
      <div class="bar"><input placeholder="Search effects" /></div>
      <div class="bar"><button class="btn grow"><span class="muted">Category</span><span style="flex:1;text-align:left">All (${data.total})</span><span class="muted">▾</span></button></div>
      <div class="list">${groups.map((g) => `<h4>${g.title}</h4>${g.items.map((n) => `<button class="pick"><span class="name clip">${n}</span><span class="muted">${g.title}</span></button>`).join('')}`).join('')}</div>`;
  }
  document.body.appendChild(el);
};
// The open effect: the real page underneath, re-laid. `wide`: a 19 inch front at a readable height, scrolling sideways.
window.fxTrialEffect = (wide) => {
  document.querySelectorAll('.fxt,.fxt-style').forEach((e) => e.remove());
  const st = document.createElement('style'); st.className = 'fxt-style';
  st.textContent = `
  .fxe-strip { display:flex; align-items:center; gap:4px; padding:4px; background:var(--color-bg-secondary); border-bottom:1px solid var(--color-border); font-size:11px; color:var(--color-text); }
  .fxe-strip .btn { min-height:44px; min-width:44px; padding:0 12px; border-radius:4px; border:1px solid var(--color-border-light); background:var(--color-bg-tertiary); display:inline-flex; align-items:center; gap:6px; white-space:nowrap; color:inherit; font:inherit; }
  .fxe-strip .sw { width:44px; height:26px; border-radius:13px; background:var(--color-accent); position:relative; flex:none; margin:0 4px; }
  .fxe-strip .sw::after { content:''; position:absolute; top:4px; left:22px; width:18px; height:18px; border-radius:50%; background:var(--color-text-inverse); }
  .fxe-strip .mix { flex:1; min-width:0; height:44px; border-radius:4px; border:1px solid var(--color-border-light); background:var(--color-bg-tertiary); position:relative; display:flex; align-items:center; padding:0 12px; overflow:hidden; }
  .fxe-strip .mix i { position:absolute; left:0; top:0; bottom:0; background:color-mix(in srgb, var(--color-accent) 30%, transparent); border-right:2px solid var(--color-accent); }
  .fxe-strip .mix span { position:relative; }
  .fxe-seg { display:flex; gap:0; padding:8px 12px 0; } .fxe-seg button { flex:1; min-height:44px; border:1px solid var(--color-border-light); background:transparent; color:var(--color-text-secondary); font:inherit; font-size:11px; } .fxe-seg button:first-child { border-radius:4px 0 0 4px; } .fxe-seg button:last-child { border-radius:0 4px 4px 0; border-left:0; }
  .fxe-seg button[aria-pressed=true] { background:var(--color-bg-tertiary); color:var(--color-accent); }
  .fxe-hint { padding:6px 12px; font-size:11px; color:var(--color-text-muted); display:flex; justify-content:space-between; }
  [data-fxe-hide] { display:none !important; }
  [data-fxe-flat] { border:0 !important; background:transparent !important; box-shadow:none !important; padding:0 !important; }
  [data-fxe-wide] { overflow-x:auto !important; padding:8px 12px !important; }
  [data-fxe-wide] > * { width:1500px !important; max-width:none !important; }`;
  document.head.appendChild(st);
  const page = document.querySelector('[data-testid="fx-editor-phone"]');
  const body = page.querySelector('.overflow-auto');
  // the effect's own title card says the name a second time, with Active, Mix and the preset
  const card = body.firstElementChild; card.setAttribute('data-fxe-flat', '');
  const titleBlock = card.firstElementChild; const preset = [...titleBlock.querySelectorAll('button')].find((b) => /▾/.test(b.textContent))?.textContent.replace('▾', '').trim() || 'Default';
  titleBlock.setAttribute('data-fxe-hide', '');
  const strip = document.createElement('div'); strip.className = 'fxe-strip';
  strip.innerHTML = `<span class="sw"></span><div class="mix"><i style="width:100%"></i><span>Mix <span style="font-family:ui-monospace,monospace">100%</span></span></div><button class="btn"><span style="color:var(--color-text-muted)">Preset</span>${preset} ▾</button><button class="btn" style="border-color:transparent;background:transparent" aria-label="More">⋯</button>`;
  body.insertAdjacentElement('beforebegin', strip);
  body.style.padding = '0';
  if (wide) {
    const svg = [...body.querySelectorAll('canvas,svg')].map((e) => ({ e, r: e.getBoundingClientRect() })).filter((x) => x.r.width > 250 && x.r.height < 60)[0];
    if (svg) {
      let box = svg.e.parentElement; while (box.parentElement && box.parentElement.getBoundingClientRect().height < 80) box = box.parentElement;
      box.setAttribute('data-fxe-wide', '');
      const seg = document.createElement('div'); seg.className = 'fxe-seg'; seg.innerHTML = '<button aria-pressed="true">Front panel</button><button>Knobs</button>';
      const hint = document.createElement('div'); hint.className = 'fxe-hint'; hint.innerHTML = '<span>Swipe sideways along the front</span><span>‹ ›</span>';
      box.insertAdjacentElement('beforebegin', seg); box.insertAdjacentElement('afterend', hint);
      // the small spectrum above and the section title say nothing the front does not
      [...card.children].forEach((c) => { if (!c.contains(box) && c !== titleBlock && c.getBoundingClientRect().bottom <= box.getBoundingClientRect().top + 2) c.setAttribute('data-fxe-hide', ''); });
      const sk = [...body.querySelectorAll('button')].find((b) => /Show Knobs/.test(b.textContent)); if (sk) sk.setAttribute('data-fxe-hide', '');
      return 'wide ' + Math.round(svg.e.getBoundingClientRect().height);
    }
    return 'no panel found';
  }
  return 'ok';
};

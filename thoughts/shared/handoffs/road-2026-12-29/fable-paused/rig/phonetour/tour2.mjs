import {open,D,audit,shot} from './lib.mjs';
const [w,h,which='all',song]=process.argv.slice(2); const {b,p,errs}=await open(+w,+h,song?{song}:{}); const n=`${w}x${h}`;
const wait=ms=>p.waitForTimeout(ms);
const state=()=>p.evaluate(()=>({sheet:!!document.querySelector('[data-ui="bottom-sheet"]'),menu:!!document.querySelector('[data-mobile-menu-list]'),modal:document.querySelectorAll('[data-ui=modal],[role=dialog]').length,fixed:[...document.querySelectorAll('body *')].filter(e=>{const s=getComputedStyle(e);const r=e.getBoundingClientRect();return s.position==='fixed'&&r.width>=innerWidth*0.9&&r.height>=innerHeight*0.6}).length}));
async function reset(){
  for(let i=0;i<3;i++){ await p.keyboard.press('Escape'); await wait(200); }
  for(let k=0;k<3;k++){ const n=await p.evaluate(()=>{const c=[...document.querySelectorAll('button')].filter(b=>/^(close|close menu|cancel|cancel ?esc|done|close dub deck|skip|exit|back|close effect pad|hide ai assistant.*|close \(esc\)|dismiss notification|exit performance mode.*)$/i.test((b.getAttribute('aria-label')||b.title||b.textContent||'').trim())&&b.getBoundingClientRect().width>1); c.forEach(x=>x.click()); return c.length}); await wait(300); if(!n) break; }
  await p.evaluate(async()=>{const m=await import('/src/stores/useUIStore.ts');const s=m.useUIStore.getState(); s.closeModal?.(); if(s.activeView!=='tracker') s.setActiveView('tracker'); if(s.trackerViewMode!=='tracker') s.setTrackerViewMode('tracker');
    const mp=await import('/src/stores/useMobilePanelStore.ts'); mp.useMobilePanelStore.getState().closePanel?.(); const xy=await import('/src/stores/useXyPadStore.ts'); xy.useXyPadStore.getState().setOpen(false);});
  await wait(500);
  const left=await p.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>{const s=getComputedStyle(e);const r=e.getBoundingClientRect();return s.position==='fixed'&&r.width>=innerWidth*0.8&&r.height>=innerHeight*0.5&&s.pointerEvents!=='none'&&s.display!=='none'}).map(e=>e.tagName+'.'+String(e.className).slice(0,50)));
  if(left.length) console.log('   LEFT OPEN after reset: '+left.join(' || '));
}
const clickText=(text,scope='body')=>p.evaluate(([text,scope])=>{const root=document.querySelector(scope)||document.body; const c=[...root.querySelectorAll('button,[role=button],[role=tab],[role=menuitem]')].filter(e=>e.getBoundingClientRect().width>1&&(e.textContent.trim().replace(/\d+$/,'')===text||e.getAttribute('aria-label')===text||e.textContent.trim()===text)); if(!c.length) return false; c[0].click(); return true;},[text,scope]);
async function step(name,fn,{keep=false}={}){
  try{ const r=await fn(); if(r===false){console.log('!! '+name+': NOT FOUND');} await wait(1300); await shot(p,`${n}-${name}`); await audit(p,name); console.log('   heads: '+await p.evaluate(()=>{const H=innerHeight;const seen=[];for(const e of document.querySelectorAll('h1,h2,h3,h4,[class*=font-medium],[class*=font-bold],[class*=font-semibold]')){const r=e.getBoundingClientRect();if(r.width<2||r.top<0||r.top>H*0.45)continue;const x=r.left+r.width/2,y=r.top+r.height/2;const t=document.elementFromPoint(x,y);if(!t||!(e.contains(t)||t.contains(e)))continue;const s=e.textContent.trim().replace(/\s+/g,' ').slice(0,26);if(s&&e.children.length<3)seen.push(s+'@'+(r.top|0))}return seen.slice(0,14).join(' | ')})); }
  catch(e){ console.log('!! '+name+' ERR '+String(e).slice(0,300)); await shot(p,`${n}-${name}-ERR`).catch(()=>{}); }
  if(!keep) await reset();
}
const menu=async(item)=>{ await clickText('Menu','nav[aria-label=Views]'); await wait(700); await p.evaluate(()=>[...document.querySelectorAll('[data-menu-fold][aria-expanded=false]')].forEach(b=>b.click())); await wait(300); return clickText(item,'[data-mobile-menu-list]'); };

const cdp=await p.context().newCDPSession(p);
const swipe=async(x,y,dx,dy,steps=10)=>{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=steps;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/steps,y:y+dy*i/steps}]});await wait(16)}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait(500)};
const byTitle=(re)=>p.evaluate(re=>{const r=new RegExp(re,'i');const b=[...document.querySelectorAll('button,[role=button]')].find(b=>b.getBoundingClientRect().width>1&&r.test((b.getAttribute('aria-label')||'')+'|'+(b.title||'')+'|'+b.textContent.trim()));if(!b)return false;b.click();return true},re);
const centre=(sel,idx=0)=>p.evaluate(([sel,idx])=>{const e=document.querySelectorAll(sel)[idx];if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,r.width|0,r.height|0]},[sel,idx]);
const trk=()=>p.evaluate(async()=>{const m=await import('/src/stores/useTrackerStore.ts');const c=await import('/src/stores/useCursorStore.ts').catch(()=>null);const s=m.useTrackerStore.getState();const cur=c?.useCursorStore?.getState?.().cursor||s.cursor;const pat=s.patterns[s.currentPatternIndex];const cell=pat?.channels?.[cur?.channelIndex??0]?.rows?.[cur?.rowIndex??0];return {pat:s.currentPatternIndex,cur:cur&&[cur.channelIndex,cur.rowIndex,cur.columnType],cell:cell&&[cell.note,cell.instrument],mute:pat?.channels?.map(c=>c.muted?1:0).join('')}});
const sets={
 edit: async()=>{
   console.log('start',JSON.stringify(await trk()));
   // type a note with a real tap on the C key, then delete
   const k=await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(b=>/^C\s*4$/.test(b.textContent.trim())||b.getAttribute('aria-label')==='C4');const r=b.getBoundingClientRect();return [r.left+r.width/2,r.bottom-12]});
   await p.touchscreen.tap(k[0],k[1]); await wait(500); console.log('after C4 tap',JSON.stringify(await trk()));
   await p.evaluate(async()=>{const m=await import('/src/stores/useTrackerStore.ts');}); 
   await step('edit-typed',async()=>true,{keep:true});
   await byTitle('^Clear cell'); await wait(400); console.log('after Clear cell',JSON.stringify(await trk()));
   // tap a cell in the grid: does the cursor go there?
   const g=await centre('[data-tracker-editor] canvas'); console.log('canvas',g);
   if(g){ await p.touchscreen.tap(g[0]+60,g[1]+40); await wait(400); console.log('after grid tap',JSON.stringify(await trk()));
     await swipe(g[0],g[1],0,-120); console.log('after swipe up in grid',JSON.stringify(await trk()));
     await swipe(g[0],g[1],-150,0); console.log('after swipe left in grid',JSON.stringify(await trk()));
     await step('edit-afterswipes',async()=>true,{keep:true}); }
   // mute with a real tap
   const m=await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(b=>/^Mute/.test(b.getAttribute('aria-label')||b.title||''));const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]});
   await p.touchscreen.tap(m[0],m[1]); await wait(400); console.log('after Mute tap',JSON.stringify(await trk())); await step('edit-muted',async()=>true,{keep:true}); await p.touchscreen.tap(m[0],m[1]);
   // channel name tap
   await step('edit-channelname',()=>p.evaluate(()=>{const b=[...document.querySelectorAll('button,div')].find(b=>/^Channel 1$/.test(b.textContent.trim())&&b.getBoundingClientRect().top>130&&b.getBoundingClientRect().top<200);b?.click();return !!b}));
   await step('edit-channelcolor',()=>byTitle('^Channel Color'));
   await step('edit-actions-scrolled',async()=>{await byTitle('^Edit actions');await wait(600);const r=await p.evaluate(()=>{const u=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Undo');let x=u;for(;x;x=x.parentElement){const s=getComputedStyle(x);if(/(auto|scroll)/.test(s.overflowY)&&x.scrollHeight>x.clientHeight+2)break}const all=[...u.parentElement.parentElement.querySelectorAll('button')].map(b=>b.textContent.trim()+'@'+(b.getBoundingClientRect().top|0));return {scrollParent:x?[x.clientHeight,x.scrollHeight]:null,all:all.join(' ')}});console.log('edit actions',JSON.stringify(r));return true});
   await step('edit-fullscreen',()=>byTitle('Fullscreen editor'));
   await byTitle('Exit fullscreen');
   await step('edit-knobbank',()=>byTitle('knob bank'));
   await byTitle('Hide knob bank');
   await step('edit-longpress',async()=>{const g=await centre('[data-tracker-editor] canvas');await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:g[0],y:g[1]}]});await wait(900);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});return true});
 },
 sheets: async()=>{
   // Editor sheet: what is in it and where
   await clickText('Editor','[data-panel-strip]'); await wait(900);
   console.log('editor sheet',await p.evaluate(()=>{const s=document.querySelector('[data-ui="bottom-sheet"]');const sc=[...s.querySelectorAll('*')].filter(e=>e.scrollWidth>e.clientWidth+4&&/(auto|scroll)/.test(getComputedStyle(e).overflowX)).map(e=>[e.clientWidth,e.scrollWidth]);return JSON.stringify({scrollers:sc,ctl:[...s.querySelectorAll('button,[role=slider],input')].map(e=>{const r=e.getBoundingClientRect();return (e.getAttribute('aria-label')||e.title||e.textContent).trim().slice(0,22)+'@'+(r.left|0)+','+(r.top|0)+' '+(r.width|0)+'x'+(r.height|0)}).join(' ; ')})}));
   await p.evaluate(()=>{const s=document.querySelector('[data-ui="bottom-sheet"]');const e=[...s.querySelectorAll('*')].find(e=>e.scrollWidth>e.clientWidth+4&&/(auto|scroll)/.test(getComputedStyle(e).overflowX));if(e)e.scrollLeft=9999}); await step('sheet-editor-scrolled',async()=>true);
   // Mixer: pull the sheet up, then swipe over a fader
   await clickText('Mixer','[data-panel-strip]'); await wait(900);
   const hd=await p.evaluate(()=>{const r=document.querySelector('[data-ui="bottom-sheet"]').getBoundingClientRect();return [r.left+r.width/2,r.top+8]});
   await swipe(hd[0],hd[1],0,-260); await step('sheet-mixer-tall',async()=>true,{keep:true});
   const vol=()=>p.evaluate(async()=>{const m=await import('/src/stores/useMixerStore.ts').catch(()=>null);const s=m?.useMixerStore?.getState?.();const t=await import('/src/stores/useTrackerStore.ts');const pt=t.useTrackerStore.getState();const p0=pt.patterns[pt.currentPatternIndex];return JSON.stringify({ch:p0.channels.slice(0,3).map(c=>[c.volume,c.pan]),sc:[...document.querySelectorAll('[data-ui="bottom-sheet"] *')].filter(e=>e.scrollHeight>e.clientHeight+4&&/(auto|scroll)/.test(getComputedStyle(e).overflowY)).map(e=>[e.clientHeight,e.scrollHeight,e.scrollTop|0]).slice(0,4)})});
   console.log('mixer before',await vol());
   const f=await p.evaluate(()=>{const s=document.querySelector('[data-ui="bottom-sheet"]');const c=[...s.querySelectorAll('[role=slider],canvas,[data-fader],.fader')].map(e=>{const r=e.getBoundingClientRect();return [e.tagName,e.getAttribute('role'),e.getAttribute('aria-label')||e.title||'',r.left|0,r.top|0,r.width|0,r.height|0,getComputedStyle(e).touchAction]});return c.slice(0,12)}); console.log('mixer sliders',JSON.stringify(f));
   const tall=f.find(x=>x[6]>60); if(tall){ await swipe(tall[3]+tall[5]/2,tall[4]+tall[6]/2,0,-60); console.log('mixer after swipe on fader',await vol()); }
   const kn=f.find(x=>/pan/i.test(x[2])); if(kn){ await swipe(kn[3]+kn[5]/2,kn[4]+kn[6]/2,0,-50); console.log('mixer after swipe on pan',await vol()); }
   await step('sheet-mixer-afterswipe',async()=>true);
   // Instrument sheet expanded
   await clickText('Instrument','[data-panel-strip]'); await wait(900); await step('sheet-instrument-expanded',()=>byTitle('Expand synth'),{keep:true});
   const kb=await p.evaluate(()=>{const s=document.querySelector('[data-ui="bottom-sheet"]');return [...s.querySelectorAll('[role=slider]')].slice(0,3).map(e=>{const r=e.getBoundingClientRect();return [r.left|0,r.top|0,r.width|0,r.height|0,getComputedStyle(e).touchAction]})}); console.log('instrument sheet knobs',JSON.stringify(kb)); await reset();
   // Order sheet: tap position 5
   await clickText('Order','[data-panel-strip]'); await wait(900);
   const o=await p.evaluate(()=>{const b=[...document.querySelectorAll('[data-ui="bottom-sheet"] button')].find(b=>/^Pos 5 /.test(b.getAttribute('aria-label')||b.title||''));const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]});
   await p.touchscreen.tap(o[0],o[1]); await wait(600); console.log('after order tap',JSON.stringify(await trk())); await reset();
 },
 pads: async()=>{
   await clickText('Pads','nav[aria-label=Views]'); await wait(1500);
   const sc=await p.evaluate(()=>[...document.querySelectorAll('*')].filter(e=>e.scrollHeight>e.clientHeight+20&&/(auto|scroll)/.test(getComputedStyle(e).overflowY)&&e.clientHeight>200).map(e=>[e.tagName,String(e.className).slice(0,40),e.clientHeight,e.scrollHeight])); console.log('pads scrollers',JSON.stringify(sc));
   await p.evaluate(()=>{const e=[...document.querySelectorAll('*')].find(e=>e.scrollHeight>e.clientHeight+20&&/(auto|scroll)/.test(getComputedStyle(e).overflowY)&&e.clientHeight>200);if(e)e.scrollTop=220}); await step('pads-scrolled',async()=>true,{keep:true});
   console.log('pad sizes',await p.evaluate(()=>[...document.querySelectorAll('button')].filter(b=>/Empty/.test(b.textContent)).slice(0,3).map(b=>{const r=b.getBoundingClientRect();return (r.width|0)+'x'+(r.height|0)}).join(' ')));
   await step('pads-loadpreset',()=>byTitle('Load Preset'),{keep:true}); await p.keyboard.press('Escape');
   await step('pads-perform',()=>byTitle('Performance mode'));
   await clickText('Pads','nav[aria-label=Views]'); await wait(800);
   await step('pads-padtap',async()=>{const b=await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(b=>/Empty/.test(b.textContent));b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]});await p.touchscreen.tap(b[0],b[1]);return true});
 },
 dj: async()=>{
   await clickText('DJ','nav[aria-label=Views]'); await wait(1500);
   for(const t of ['Mixer','Deck B','Crate','Playlist','More']){ await step('dj-'+t.replace(/ /g,''),()=>clickText(t),{keep:true}); if(/Crate|Playlist|More/.test(t)){await p.keyboard.press('Escape'); await clickText(t); await wait(300);} }
   for(const t of ['Scratch','Loop & Cue','Mix']){ await clickText('Deck A'); await step('dj-pane-'+t.replace(/[^A-Za-z]/g,''),()=>clickText(t),{keep:true}); }
   await reset();
 },
 misc: async()=>{
   await step('xy-pad',async()=>{await p.evaluate(async()=>{const xy=await import('/src/stores/useXyPadStore.ts');xy.useXyPadStore.getState().setOpen(true)});await wait(800);console.log('xy',await p.evaluate(()=>{const c=[...document.querySelectorAll('canvas,[data-xy-pad],[data-xy-surface]')].map(e=>{const r=e.getBoundingClientRect();return [e.tagName,Object.keys(e.dataset).join(','),r.left|0,r.top|0,r.width|0,r.height|0]});return JSON.stringify(c.slice(0,10))}));return true},{keep:true});
   await step('xy-touchpad',()=>clickText('Touch pad'));
   await step('browse-online',async()=>{await clickText('Browse','nav[aria-label=Views]');await wait(1200);console.log('browse rows',await p.evaluate(()=>{const rows=[...document.querySelectorAll('button,div')].filter(e=>e.querySelector(':scope > svg.lucide-folder')||false).slice(0,2).map(e=>e.outerHTML.slice(0,400));return rows.join('\n')}));return clickText('Online')});
   await step('browse-songsfolder',async()=>{await clickText('Browse','nav[aria-label=Views]');await wait(1200);return p.evaluate(()=>{const e=[...document.querySelectorAll('svg.lucide-folder')].map(s=>s.closest('button,[role=button],div[class*=cursor]')).filter(Boolean)[1];if(!e)return false;e.click();e.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return true})});
   await step('help-tutorial',async()=>{await menu('Help');await wait(900);return clickText('Tutorial')});
   await step('settings-audio',async()=>{await menu('Settings');await wait(900);return clickText('Audio')});
   await step('settings-appearance',async()=>{await menu('Settings');await wait(900);return clickText('Appearance')});
   await step('menu-signin',async()=>{await clickText('Menu','nav[aria-label=Views]');await wait(700);return p.evaluate(()=>{const b=[...document.querySelectorAll('[data-mobile-menu-list] button')].find(b=>/Sign In/.test(b.textContent));b?.click();return !!b})});
   await step('menu-addhome',()=>menu('Add to Home Screen'));
   await step('menu-bottom',async()=>{await clickText('Menu','nav[aria-label=Views]');await wait(700);await p.evaluate(()=>{document.querySelector('[data-mobile-menu-list]').scrollTop=99999});return true});
   await step('tab-longpress',async()=>{const c=await p.evaluate(()=>{const b=document.querySelector('nav[aria-label=Views] button');const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]});await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:c[0],y:c[1]}]});await wait(800);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});return true});
 },
 inst: async()=>{
   const kinds=await p.evaluate(async()=>{const m=await import('/src/stores/useInstrumentStore.ts');const seen={};const out=[];for(const i of m.useInstrumentStore.getState().instruments){if(!seen[i.synthType]){seen[i.synthType]=1;out.push([i.id,i.synthType,i.name])}}return out}); console.log('kinds',JSON.stringify(kinds));
   for(const [id,type] of kinds.slice(0,7)){
     await step('inst-'+type,async()=>{await p.evaluate(async id=>{const m=await import('/src/stores/useInstrumentStore.ts');m.useInstrumentStore.getState().setCurrentInstrument(id)},id);await menu('Instrument Editor');await wait(2500);
       console.log('  body',await p.evaluate(()=>{const kn=[...document.querySelectorAll('[role=slider]')].filter(e=>e.getBoundingClientRect().width>1);const sz={};kn.forEach(e=>{const r=e.getBoundingClientRect();const k=(r.width|0)+'x'+(r.height|0);sz[k]=(sz[k]||0)+1});const sc=[...document.querySelectorAll('*')].filter(e=>e.scrollHeight>e.clientHeight+20&&/(auto|scroll)/.test(getComputedStyle(e).overflowY)&&e.clientHeight>150).map(e=>[e.clientHeight,e.scrollHeight,e.clientWidth,e.scrollWidth]);const first=kn[0]?.getBoundingClientRect().top|0;return JSON.stringify({knobs:kn.length,sizes:sz,firstKnobTop:first,scrollers:sc.slice(0,3),docW:document.documentElement.scrollWidth,wide:[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+4&&e.getBoundingClientRect().width<innerWidth*3&&e.getBoundingClientRect().left<innerWidth).length})}));return true},{keep:true});
     await p.evaluate(()=>{const e=[...document.querySelectorAll('*')].filter(e=>e.scrollHeight>e.clientHeight+20&&/(auto|scroll)/.test(getComputedStyle(e).overflowY)&&e.clientHeight>150)[0];if(e)e.scrollTop=e.clientHeight*0.9}); await wait(500); await shot(p,`${n}-inst-${type}-2`);
     await reset();
   }
 },
};
try{ for(const k of (which==='all'?Object.keys(sets):which.split(','))){ console.log('==== '+k); await sets[k](); } console.log('errs',errs.slice(0,8)); }
catch(e){console.log('FATAL',String(e).slice(0,500))} finally{await b.close()}

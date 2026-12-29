import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
export const D='/tmp/claude-0/s/446122975109/scratchpad/phonetour/shots2';
const SONG='/home/user/DEViLBOX/public/data/songs/devilbox/';
export async function open(w,h,{song='Duty Cycle.dbx',theme,query='',load=true}={}){
  const b=await chromium.launch({args:['--mute-audio','--enable-unsafe-swiftshader']});
  const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,hasTouch:true,isMobile:true});
  const p=await ctx.newPage(); const errs=[]; p.on('crash',()=>console.log('PAGE CRASH')); b.on('disconnected',()=>console.log('BROWSER GONE')); p.on('pageerror',e=>errs.push(String(e).slice(0,200)));
  await p.goto('http://127.0.0.1:5247/?quiet'+query,{waitUntil:'domcontentloaded',timeout:240000});
  try{await p.waitForFunction(()=>document.querySelector('[data-tracker-editor]'),null,{timeout:180000})}catch(e){await p.screenshot({path:D+'/fail.png'});console.log(errs.slice(0,10));await b.close();throw e}
  await p.waitForTimeout(3000);
  if(theme) await p.evaluate(async t=>{const m=await import('/src/stores/useThemeStore.ts');m.useThemeStore.getState().setTheme(t)},theme);
  if(!load){await p.waitForTimeout(2000);return {b,p,errs};}
  const b64=fs.readFileSync(SONG+song).toString('base64');
  await p.evaluate(async([b64,name])=>{const u=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([u],name));
    const t=document.querySelector('[data-tracker-editor]');t.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));},[b64,song]);
  await p.getByRole('button',{name:'Load Project'}).click({timeout:60000});
  await p.waitForFunction(()=>!/Load Project\?|Scanning|Loading this project/.test(document.body.innerText),null,{timeout:300000,polling:1000});
  await p.waitForTimeout(5000);
  for(let i=0;i<5;i++){const n=await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='Skip'||/dismiss/i.test(b.getAttribute('aria-label')||''));b.forEach(x=>x.click());return b.length});if(!n)break;await p.waitForTimeout(1000)}
  return {b,p,errs};
}
// audit: what a thumb meets on the screen as it is now
export async function audit(p,label){
  const r=await p.evaluate(()=>{
    const W=innerWidth,H=innerHeight; const nav=document.querySelector('nav[aria-label=Views]'); const nr=nav?.getBoundingClientRect();
    const vis=e=>{const r=e.getBoundingClientRect(); if(r.width<2||r.height<2) return null; const s=getComputedStyle(e); if(s.visibility==='hidden'||s.display==='none'||+s.opacity===0) return null;
      const cx=Math.min(W-1,Math.max(0,r.left+r.width/2)), cy=Math.min(H-1,Math.max(0,r.top+r.height/2)); return r;};
    const top=e=>{const r=e.getBoundingClientRect(); const x=r.left+r.width/2,y=r.top+r.height/2; if(x<0||y<0||x>=W||y>=H) return 'off'; const t=document.elementFromPoint(x,y); return t&&(e.contains(t)||t.contains(e))?'ok':'covered:'+(t?.tagName+'.'+String(t?.className?.baseVal??t?.className).slice(0,40))};
    const name=e=>(e.getAttribute('aria-label')||e.title||e.textContent||e.getAttribute('placeholder')||e.tagName).trim().replace(/\s+/g,' ').slice(0,28);
    const els=[...document.querySelectorAll('button,a[href],input,select,textarea,[role=button],[role=tab],[role=slider],[role=menuitem],[role=option],[role=switch]')];
    const small=[],off=[],cov=[]; let n=0;
    for(const e of els){const r=vis(e); if(!r) continue; n++; const t=top(e);
      if(t==='off'){ // off screen: only a fault if no scroll parent can bring it
        let sc=false; for(let x=e.parentElement;x;x=x.parentElement){const s=getComputedStyle(x); if(/(auto|scroll)/.test(s.overflowY+s.overflowX)&&(x.scrollHeight>x.clientHeight+2||x.scrollWidth>x.clientWidth+2)){sc=true;break}}
        if(!sc) off.push(name(e)+' @'+Math.round(r.left)+','+Math.round(r.top)+' '+Math.round(r.width)+'x'+Math.round(r.height)); continue;}
      if(t!=='ok'){cov.push(name(e)+' @'+Math.round(r.left)+','+Math.round(r.top)+' '+t); continue;}
      if(r.width<40||r.height<40) small.push(name(e)+' '+Math.round(r.width)+'x'+Math.round(r.height));
    }
    const tiny=new Map(); const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT); let t; let cut=[];
    while(t=w.nextNode()){const s=t.textContent.trim(); if(!s) continue; const e=t.parentElement; const r=e.getBoundingClientRect(); if(r.width<1||r.bottom<0||r.top>H) continue; const fs=parseFloat(getComputedStyle(e).fontSize); if(fs<10){tiny.set(fs,(tiny.get(fs)||0)+1)}
      if(e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).overflow!=='visible'&&/ellipsis|clip/.test(getComputedStyle(e).textOverflow+getComputedStyle(e).overflowX+'hidden')&&s.length>3&&e.children.length===0) cut.push(s.slice(0,24))}
    return {vp:W+'x'+H,docW:document.documentElement.scrollWidth,bodyH:document.documentElement.scrollHeight,nav:nr&&[nr.left|0,nr.top|0,nr.right|0,nr.bottom|0],controls:n,small:small.length,smallEx:small.slice(0,14),off:off.slice(0,10),offN:off.length,covered:cov.slice(0,8),covN:cov.length,tiny:[...tiny],cut:cut.slice(0,10),cutN:cut.length,dialogs:[...document.querySelectorAll('[role=dialog],[data-ui=modal],[data-ui="bottom-sheet"]')].map(d=>{const r=d.getBoundingClientRect();return (d.getAttribute('aria-label')||d.dataset.ui||'dlg')+' '+[r.left|0,r.top|0,r.right|0,r.bottom|0]})};
  });
  const inOverlay=r.dialogs.length>0; console.log('## '+label+' ctl='+r.controls+' small='+r.small+' offN='+r.offN+' covN='+(inOverlay?'(overlay)':r.covN)+' docW='+r.docW+' tiny='+JSON.stringify(r.tiny)+' cutN='+r.cutN+' dlg='+JSON.stringify(r.dialogs)+'\n   small: '+r.smallEx.join(' ; ')+(r.offN?'\n   off: '+r.off.join(' ; '):'')+(!inOverlay&&r.covN?'\n   cov: '+r.covered.join(' ; '):'')+(r.cutN?'\n   cut: '+r.cut.join(' ; '):'')); return r;
}
export async function shot(p,name){ await p.screenshot({path:D+'/'+name+'.png'}); }
export const tapText=async(p,text,scope='')=>{const l=p.locator(`${scope} button, ${scope} [role=button], ${scope} [role=tab], ${scope} [role=menuitem]`.trim(),{hasText:text}).first(); await l.tap({timeout:8000}); await p.waitForTimeout(900)};

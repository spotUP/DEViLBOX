import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
export const D='/tmp/claude-0/s/446122975109/scratchpad/panels';
const SONG='/home/user/DEViLBOX/.claude/worktrees/agent-a7b2057e8a5de4b92/public/data/songs/devilbox/';
export async function open(w,h,{song='Duty Cycle.dbx',touch=false,dsf=2,before}={}){
  const b=await chromium.launch({args:['--mute-audio','--enable-unsafe-swiftshader']});
  const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:dsf,hasTouch:touch,isMobile:touch});
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(String(e).slice(0,200)));
  if(before) await p.addInitScript(before);
  await p.goto('http://127.0.0.1:'+(process.env.PORT||5231)+'/?quiet',{waitUntil:'domcontentloaded',timeout:240000});
  p.on('console',m=>m.type()==='error'&&errs.push(m.text().slice(0,200)));try{await p.waitForFunction(()=>document.querySelector('[data-tracker-editor]'),null,{timeout:120000})}catch(e){await p.screenshot({path:D+'/fail.png'});console.log(errs.slice(0,10));await b.close();throw e}
  await p.waitForTimeout(3000);
  const b64=fs.readFileSync(SONG+song).toString('base64');
  await p.evaluate(async([b64,name])=>{const u=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([u],name));
    const t=document.querySelector('[data-tracker-editor]');t.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));},[b64,song]);
  await p.getByRole('button',{name:'Load Project'}).click({timeout:60000});
  await p.waitForFunction(()=>!/Load Project\?|Scanning|Loading this project/.test(document.body.innerText)&&/Duty Cycle/.test(document.body.innerText),null,{timeout:300000,polling:1000});
  await p.waitForTimeout(3000);
  await p.evaluate(()=>document.querySelectorAll('[role=alert] button[aria-label*="lose" i],[aria-label="Dismiss"]').forEach(b=>b.click()));
  await p.waitForTimeout(4000); for(let i=0;i<5;i++){const n=await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='Skip');b.forEach(x=>x.click());return b.length});if(!n)break;await p.waitForTimeout(1000)}
  return {b,p,errs};
}
export const audit=(sel)=>`(()=>{
 const root=${sel}; if(!root) return {missing:true};
 const vw=innerWidth,vh=innerHeight,name=e=>(e.getAttribute('aria-label')||e.title||e.textContent||e.className||'').toString().slice(0,40);
 const ctl=[...root.querySelectorAll('button,input,select,[role=slider],[role=tab],[data-ui="fader-track"],.knob-container')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0});
 const out={controls:ctl.length,cut:[],needsDown:[],sideways:0,overlap:[],text:[]}; const vis=[];
 for(const e of ctl){const r=e.getBoundingClientRect();let v={l:r.left,t:r.top,r:r.right,b:r.bottom},cut=false,dn=false,sx=false,scrX=false,scrY=false;
  for(let a=e.parentElement;a;a=a.parentElement){const s=getComputedStyle(a),q=a.getBoundingClientRect(),X=s.overflowX,Y=s.overflowY;
   const l=q.left+a.clientLeft,t=q.top+a.clientTop,ri=l+a.clientWidth,bo=t+a.clientHeight;
   if(X!=='visible'){if(v.l<l-1||v.r>ri+1){if(/auto|scroll/.test(X)){sx=true}else cut=true} v.l=Math.max(v.l,l);v.r=Math.min(v.r,ri)}
   if(Y!=='visible'){if(v.t<t-1||v.b>bo+1){if(/auto|scroll/.test(Y)){dn=true}else if(!dn)cut=true} v.t=Math.max(v.t,t);v.b=Math.min(v.b,bo)}
  }
  if(v.r>vw+1||v.b>vh+1||v.l<-1||v.t<-1)cut=true;
  if(sx){out.sideways++; if(dn)out.needsDown.push(name(e)); else if(cut&&v.r-v.l>2&&0)out.cut.push(name(e));} else if(dn)out.needsDown.push(name(e)); else if(cut)out.cut.push(name(e)+' '+[r.left,r.top,r.right,r.bottom].map(Math.round));
  if(v.r-v.l>2&&v.b-v.t>2)vis.push([e,v]);}
 for(let i=0;i<vis.length;i++)for(let j=i+1;j<vis.length;j++){const[a,x]=vis[i],[b,y]=vis[j];if(a.contains(b)||b.contains(a))continue;
  if(Math.min(x.r,y.r)-Math.max(x.l,y.l)>1.5&&Math.min(x.b,y.b)-Math.max(x.t,y.t)>1.5)out.overlap.push(name(a)+' x '+name(b))}
 out.text=[...root.querySelectorAll('button,span,label')].filter(e=>e.clientWidth>0&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).overflowX!=='visible').map(name);
 const c=document.querySelector('[data-tracker-editor]').getBoundingClientRect(),q=root.getBoundingClientRect();
 out.column=[c.width|0,c.height|0]; out.panel=[q.left|0,q.top|0,q.right|0,q.bottom|0,'h'+(q.height|0)];
 out.scrollers=[root,...root.querySelectorAll('*')].filter(e=>{const s=getComputedStyle(e);return (/auto|scroll/.test(s.overflowY)&&e.scrollHeight>e.clientHeight+1)||(/auto|scroll/.test(s.overflowX)&&e.scrollWidth>e.clientWidth+1)}).map(e=>(e.dataset.testid||e.className).toString().slice(0,40)+' dy'+(e.scrollHeight-e.clientHeight)+' dx'+(e.scrollWidth-e.clientWidth));
 const pc=[...document.querySelectorAll('[data-tracker-editor] canvas')].map(e=>e.getBoundingClientRect()).filter(r=>r.width>200&&r.height>40).sort((a,b)=>b.width*b.height-a.width*a.height)[0];
 out.pattern=pc?[pc.top|0,pc.bottom|0,'h'+(pc.height|0)]:null;
 const sum=a=>a.length+(a.length?': '+[...new Set(a)].slice(0,10).join(' | '):'');
 for(const k of['cut','needsDown','overlap','text'])out[k]=sum(out[k]);
 return out})()`;
export const MIX=`document.querySelector('[data-testid="mixer-panel"]')`, DUB=`document.querySelector('[data-testid="dub-deck-tabs"]')?.parentElement?.parentElement`;

export async function press(p,re){const ok=await p.evaluate(src=>{const re=new RegExp(src,'i');const b=[...document.querySelectorAll('button')].find(e=>e.getBoundingClientRect().width>0&&re.test((e.title||'')+'|'+(e.getAttribute('aria-label')||'')+'|'+e.textContent));if(!b)return null;b.click();return (b.title||b.textContent)},re.source);await settle(p);return ok}
export const shape=(p,id)=>p.evaluate(async id=>{const m=await import('/src/stores/useUIStore.ts');m.useUIStore.getState().setDubDeckShape(id)},id).then(()=>settle(p));
export const tab=(p,t)=>p.evaluate(t=>[...document.querySelectorAll('[data-testid="dub-deck-tabs"] button')].find(b=>b.textContent.toLowerCase().startsWith(t)).click(),t).then(()=>settle(p));

export async function settle(p){await p.waitForTimeout(600);let last='',same=0;for(let i=0;i<60&&same<4;i++){const k=await p.evaluate(()=>JSON.stringify([...document.querySelectorAll('[data-testid="mixer-panel"],[data-testid="dub-deck-tabs"],[data-tracker-editor] canvas')].map(e=>{const r=e.getBoundingClientRect();return[r.top|0,r.bottom|0,r.width|0]})));same=k===last?same+1:0;last=k;await p.waitForTimeout(300)}
 await p.evaluate(()=>document.querySelectorAll('button[aria-label*="ismiss"],[class*="toast" i] button').forEach(b=>b.click()))}

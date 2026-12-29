import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
export const D='/tmp/claude-0/s/446122975109/scratchpad/phone';
const SONG='/home/user/DEViLBOX/.claude/worktrees/agent-a907f2c0b9f96847c/public/data/songs/devilbox/';
export async function open(w,h,{song='Duty Cycle.dbx',theme,query='',load=true}={}){
  const b=await chromium.launch({args:['--mute-audio','--enable-unsafe-swiftshader']});
  const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,hasTouch:true,isMobile:true});
  const p=await ctx.newPage(); const errs=[]; p.on('crash',()=>console.log('PAGE CRASH')); b.on('disconnected',()=>console.log('BROWSER GONE')); p.on('pageerror',e=>errs.push(String(e).slice(0,200)));
  await p.goto('http://127.0.0.1:5241/?quiet'+query,{waitUntil:'domcontentloaded',timeout:240000});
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

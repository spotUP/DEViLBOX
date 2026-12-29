import {open,D} from './lib.mjs';
import fs from 'fs';
const [w,h,theme,query='']=process.argv.slice(2); const {b,p,errs}=await open(+w,+h,{query});
const setCur=id=>p.evaluate(async id=>{const m=await import('/src/stores/useInstrumentStore.ts');m.useInstrumentStore.getState().setCurrentInstrument(id)},id);
const firstKnob=()=>p.evaluate(()=>{const r=document.querySelector('[data-phone-sections-root]');const k=[...r.querySelectorAll('.knob-container,[data-faceplate-frame]')].find(e=>e.getBoundingClientRect().height>0);return k?Math.round(k.getBoundingClientRect().top):null});
try{
 await p.addScriptTag({content:fs.readFileSync(D+'/trial.js','utf8')});
 await p.locator('nav[aria-label=Views] button',{hasText:'Instruments'}).tap(); await p.waitForTimeout(900);
 await p.locator('[title="Edit current instrument"]').tap(); await p.waitForTimeout(2500);
 // instrument 6 becomes an OPL chip through Browse Synths
 await setCur(6); await p.waitForTimeout(1500);
 await p.locator('[data-phone-editor-header] [aria-label=More]').tap(); await p.waitForTimeout(300);
 await p.locator('[role=menuitem]',{hasText:'Browse Synths'}).tap(); await p.waitForTimeout(1500);
 await p.evaluate(()=>document.querySelector('[data-synth-type="FurnaceOPL"]').scrollIntoView({block:'center'})); await p.waitForTimeout(300);
 await p.locator('[data-synth-type="FurnaceOPL"]').first().tap(); await p.waitForTimeout(3500);
 for(const [id,name] of [[1,'wobble'],[6,'opl'],[34,'plaits']]){
  for(const layout of ['before','a','b']){
   await setCur(id===1?2:1); await p.waitForTimeout(700); await setCur(id); await p.waitForTimeout(2500);
   await p.evaluate(()=>{document.querySelectorAll('.trial-bottom').forEach(e=>e.remove())});
   let info=null; if(layout!=='before') info=await p.evaluate(l=>window.applyEditorTrial(l),layout);
   await p.waitForTimeout(500);
   await p.screenshot({path:`${D}/h-${layout==='before'?'before':'trial-'+layout}-${theme}-${w}x${h}-${name}.png`});
   console.log(name,layout,'first control at y',await firstKnob(),'of',h,info?JSON.stringify(info.titles):'');
   await p.evaluate(()=>{document.querySelectorAll('style').forEach(s=>{if(/trial-strip/.test(s.textContent))s.remove()});document.querySelectorAll('.trial-bottom,.trial-strip,.trial-pager,.trial-preset').forEach(e=>e.remove())});
  }
 }
 console.log(errs.slice(0,3));
}catch(e){console.log('ERR',String(e).slice(0,500)); await p.screenshot({path:`${D}/h-ERR.png`}).catch(()=>{})}finally{await b.close()}

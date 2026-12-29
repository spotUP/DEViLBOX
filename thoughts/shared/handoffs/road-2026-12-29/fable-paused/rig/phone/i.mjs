import {open,D} from './lib.mjs';
const [w,h]=process.argv.slice(2); const {b,p,errs}=await open(+w,+h);
const cur=()=>p.evaluate(async()=>{const m=await import('/src/stores/useInstrumentStore.ts');return m.useInstrumentStore.getState().currentInstrumentId});
const st=async()=>[await cur(),await p.evaluate(()=>!!document.querySelector('[data-ui="bottom-sheet"] [data-instrument-list]')),await p.evaluate(()=>!!document.querySelector('[data-phone-editor-header]'))];
try{
 await p.locator('nav[aria-label=Views] button',{hasText:'Instruments'}).tap(); await p.waitForTimeout(900);
 await p.locator('[data-ui="bottom-sheet"] .instrument-list-item').nth(4).tap(); await p.waitForTimeout(600);
 console.log('after row tap [current, list open, editor open]',await st());
 await p.screenshot({path:`${D}/f-after-${w}x${h}-list-tap-selects.png`});
 console.log('row',await p.evaluate(()=>{const r=document.querySelector('[data-ui="bottom-sheet"] .instrument-list-item');return Math.round(r.getBoundingClientRect().height)+' '+[...r.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||'').slice(0,16)+' '+Math.round(b.getBoundingClientRect().width)+'x'+Math.round(b.getBoundingClientRect().height)).join(' | ')+' name '+Math.round(r.querySelector('span.truncate').getBoundingClientRect().width)}));
 // slow drag to scroll must not select
 const cdp=await p.context().newCDPSession(p); const box=await p.evaluate(()=>{const r=document.querySelector('[data-ui="bottom-sheet"] [data-instrument-list]').getBoundingClientRect();return [r.left+120,r.top+r.height/2]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box[0],y:box[1]}]});
 for(let i=1;i<=20;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box[0],y:box[1]-8*i}]});await p.waitForTimeout(40)}
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); await p.waitForTimeout(500);
 console.log('after slow drag',await st(),'scrollTop',await p.evaluate(()=>document.querySelector('[data-ui="bottom-sheet"] [data-instrument-list]').scrollTop));
 await p.locator('[data-ui="bottom-sheet"] [data-instrument-edit]').nth(3).tap(); await p.waitForTimeout(2500);
 console.log('after row Edit',await st(), await p.evaluate(()=>document.querySelector('[data-phone-editor-header] [data-instrument-name]')?.textContent));
 await p.locator('[data-phone-editor-header] [title^="Choose"]').tap(); await p.waitForTimeout(800);
 console.log('editor list: pencils',await p.evaluate(()=>document.querySelectorAll('[data-ui="bottom-sheet"] [data-instrument-edit]').length));
 await p.locator('[data-ui="bottom-sheet"] [data-instrument-id="2"]').tap(); await p.waitForTimeout(1200);
 console.log('after tap in the editor list',await st(), await p.evaluate(()=>[document.querySelector('[data-phone-editor-header] [data-instrument-name]')?.textContent,document.querySelectorAll('[data-phone-editor-header]').length]));
 console.log(errs.slice(0,3));
}catch(e){console.log('ERR',String(e).slice(0,500))}finally{await b.close()}

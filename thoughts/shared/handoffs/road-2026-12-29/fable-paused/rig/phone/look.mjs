import {open,D} from './lib.mjs';
const [w,h,tag='a',theme]=process.argv.slice(2); const {b,p,errs}=await open(+w,+h,{theme});
const n=`${D}/${tag}-${w}x${h}`;
const navq=+w>+h?'nav[aria-label=Views] button':'nav[aria-label=Views] button';
try{
 await p.screenshot({path:`${n}-tracker.png`});
 console.log('nav',(await p.evaluate(()=>[...document.querySelectorAll('nav[aria-label=Views] button')].map(e=>{const r=e.getBoundingClientRect(),s=e.querySelector('span:last-child');return e.textContent+' '+Math.round(r.width)+'x'+Math.round(r.height)+' label '+s.scrollWidth+'/'+Math.round(e.clientWidth)}))).join(' | '));
 console.log('strip',await p.evaluate(()=>{const s=document.querySelector('[data-panel-strip]');return s&&[s.clientWidth,s.scrollWidth,[...s.querySelectorAll('button')].map(e=>e.textContent+'@'+Math.round(e.getBoundingClientRect().left)+'-'+Math.round(e.getBoundingClientRect().right)).join(' ')]}));
 // choose instrument 30, so the list must open there
 await p.evaluate(async()=>{const m=await import('/src/stores/useInstrumentStore.ts');m.useInstrumentStore.getState().setCurrentInstrument(30)});
 await p.waitForTimeout(500);
 await p.locator('nav[aria-label=Views] button',{hasText:'Instruments'}).tap();
 await p.waitForTimeout(1500);
 await p.screenshot({path:`${n}-list.png`});
 const info=()=>p.evaluate(()=>{const s=document.querySelector('[data-ui="bottom-sheet"]');if(!s)return null;const r=s.getBoundingClientRect();
  const rows=[...s.querySelectorAll('.instrument-list-item')];const L=s.querySelector('[data-instrument-list]');const lr=L.getBoundingClientRect();
  const c=s.querySelector('.instrument-list-item.bg-ft2-cursor');
  return {sheet:[r.top|0,r.bottom|0],rows:rows.length,rowH:[...new Set(rows.map(e=>Math.round(e.getBoundingClientRect().height)))],list:[lr.top|0,lr.bottom|0,L.scrollTop,L.scrollHeight],
   inView:rows.filter(e=>{const q=e.getBoundingClientRect();return q.top>=lr.top&&q.bottom<=lr.bottom}).length,
   buttons:[...s.querySelectorAll('button')].filter(e=>!e.closest('.instrument-list-item')).map(e=>(e.getAttribute('aria-label')||e.title||e.textContent).slice(0,30)+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height)).join(' | '),
   rowBtn:(()=>{const q=rows[0].querySelector('button').getBoundingClientRect();return Math.round(q.width)+'x'+Math.round(q.height)})(),
   cur:c&&[c.dataset.instrumentId,c.getBoundingClientRect().top|0,c.getBoundingClientRect().bottom|0],
   cutNames:rows.filter(e=>{const t=e.querySelector('span.truncate');return t&&t.scrollWidth>t.clientWidth+1}).map(e=>e.dataset.instrumentId).join(','),
   nameW:(()=>{const t=rows[0].querySelector('span.truncate,span[title].justify-self-start');return t&&Math.round(t.parentElement.getBoundingClientRect().width)})()}});
 console.log('sheet',JSON.stringify(await info()));
 // finger scroll inside the list
 const cdp=await p.context().newCDPSession(p);
 const box=await p.evaluate(()=>{const r=document.querySelector('[data-ui="bottom-sheet"] [data-instrument-list]').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box[0],y:box[1]}]}); for(let i=1;i<=10;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box[0],y:box[1]-12*i}]});await p.waitForTimeout(16)} await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await p.waitForTimeout(600);
 const a=await info(); console.log('after finger scroll',JSON.stringify(a&&{list:a.list,sheet:a.sheet}));
 await p.screenshot({path:`${n}-list-scrolled.png`});
 // tap a row: chooses and closes
 await p.locator('[data-ui="bottom-sheet"] .instrument-list-item').nth(12).tap();
 await p.waitForTimeout(700);
 console.log('after row tap',await p.evaluate(async()=>{const m=await import('/src/stores/useInstrumentStore.ts');return [m.useInstrumentStore.getState().currentInstrumentId,!!document.querySelector('[data-ui="bottom-sheet"]'),[...document.querySelectorAll('[role=dialog],[data-ui=modal]')].length]}));
 await p.locator('nav[aria-label=Views] button',{hasText:'Instruments'}).tap(); await p.waitForTimeout(800);
 { const t=await p.evaluate(()=>{const r=document.querySelector('[data-ui="bottom-sheet"] h3').getBoundingClientRect();return [r.left+20,r.top+8]});
   const H=await p.evaluate(()=>innerHeight);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:t[0],y:t[1]}]});
   for(let i=1;i<=10;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:t[0],y:t[1]+(H*0.5)*i/10}]});await p.waitForTimeout(16)}
   const mid=await p.evaluate(()=>Math.round(document.querySelector('[data-ui="bottom-sheet"]')?.getBoundingClientRect().top));
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); await p.waitForTimeout(600);
   console.log('pull down on title: sheet top while dragging',mid,'open after',await p.evaluate(()=>!!document.querySelector('[data-ui="bottom-sheet"]'))); }
 await p.locator('nav[aria-label=Views] button',{hasText:'Menu'}).tap();
 await p.waitForTimeout(1200);
 await p.screenshot({path:`${n}-menu.png`});
 console.log('menu',await p.evaluate(()=>{const l=document.querySelector('[data-mobile-menu-list]');return l&&[l.clientHeight,l.scrollHeight,[...l.querySelectorAll('h3,button')].map(e=>(e.tagName==='H3'?'# ':'')+e.textContent.trim().slice(0,22)).join(' / ')]}));
 await p.evaluate(()=>{document.querySelector('[data-mobile-menu-list]').scrollTop=700}); await p.waitForTimeout(400);
 await p.screenshot({path:`${n}-menu2.png`});
 console.log(errs.slice(0,5));
}catch(e){console.log("ERR",String(e).slice(0,1500)); console.log(await p.evaluate(()=>{const n=[...document.querySelectorAll("nav[aria-label=Views] button")].find(b=>/Instruments/.test(b.textContent));const r=n.getBoundingClientRect();const e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);let o=[];for(let x=e;x&&o.length<5;x=x.parentElement)o.push(x.tagName+"."+String(x.className.baseVal??x.className).slice(0,70));return o}).catch(String)); await p.screenshot({path:n+"-ERR.png"}).catch(()=>{})}finally{await b.close()}

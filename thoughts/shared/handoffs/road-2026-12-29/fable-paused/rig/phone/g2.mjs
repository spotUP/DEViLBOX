import {open,D} from './lib.mjs';
const [w,h,tag,query='']=process.argv.slice(2); const {b,p,errs}=await open(+w,+h,{query});
const g=`${D}/g-before-${tag}-${w}x${h}`;
const step=async(name,fn)=>{try{await fn()}catch(e){console.log('ERR',name,String(e).split('\n')[0].slice(0,300)); await p.screenshot({path:`${g}-ERR-${name}.png`}).catch(()=>{})}};
const small=()=>p.evaluate(()=>{const s=[...document.querySelectorAll('[data-testid="fx-editor-phone"] button,[data-testid="fx-editor-phone"] [role=slider],[data-testid="fx-editor-phone"] input,[data-testid="fx-editor-phone"] .knob-container')].filter(b=>{const q=b.getBoundingClientRect();return q.width>0&&q.top<innerHeight&&q.bottom>0&&(q.width<43||q.height<43)}).map(b=>(b.getAttribute('aria-label')||b.title||b.textContent||b.className).toString().trim().slice(0,16)+' '+Math.round(b.getBoundingClientRect().width)+'x'+Math.round(b.getBoundingClientRect().height));return s.length+': '+[...new Set(s)].slice(0,30).join(' | ')});
try{
 await p.locator('[data-panel-strip] button',{hasText:'Master Effects'}).tap(); await p.waitForTimeout(2500);
 await p.screenshot({path:`${g}-empty.png`});
 await step('preset',async()=>{
  await p.locator('[data-master-preset-toggle]').first().tap(); await p.waitForTimeout(800); await p.screenshot({path:`${g}-presets.png`});
  console.log('preset list small',await small());
  await p.getByText('Chip Metal',{exact:true}).first().tap(); await p.waitForTimeout(2500);
  console.log('preset list still open',await p.evaluate(()=>/Search presets/.test(document.body.innerHTML)), 'page scrollX',await p.evaluate(()=>[document.scrollingElement.scrollLeft,document.querySelector('[data-testid="fx-editor-phone"]').getBoundingClientRect().left,document.querySelector('[data-testid="fx-editor-phone"]').parentElement.scrollLeft]));
  await p.locator('[data-master-preset-toggle]').first().tap(); await p.waitForTimeout(600); await p.screenshot({path:`${g}-chain-after-preset.png`});
  console.log('after closing: offsets',await p.evaluate(()=>{const e=document.querySelector('[data-testid="fx-editor-phone"]');const o=[];for(let x=e;x;x=x.parentElement)if(x.scrollLeft)o.push(x.className.toString().slice(0,40)+' '+x.scrollLeft);return o}));
 });
 await step('add',async()=>{
  for(const q of ['BBE','3630']){
   await p.getByRole('button',{name:/Add effect/i}).first().tap(); await p.waitForTimeout(900);
   if(q==='BBE'){await p.screenshot({path:`${g}-add.png`}); console.log('add small',await small()); console.log('add text',(await p.evaluate(()=>document.querySelector('[data-testid="fx-editor-phone"]').innerText)).replace(/\n+/g,' / ').slice(0,500));}
   const inp=p.locator('[data-testid="fx-editor-phone"] input').first(); await inp.fill(q); await p.waitForTimeout(700);
   if(q==='BBE') await p.screenshot({path:`${g}-add-search.png`});
   console.log(q,'found',await p.evaluate(()=>[...document.querySelectorAll('[data-testid="fx-editor-phone"] button')].filter(b=>b.getBoundingClientRect().width>0).map(b=>(b.getAttribute('aria-label')||b.title||b.textContent).trim().slice(0,30)).slice(2,8))); const hit=p.locator('[data-testid="fx-editor-phone"] button:visible',{hasText:/^Add$/}).first(); await hit.tap(); await p.waitForTimeout(2500);
   await p.screenshot({path:`${g}-open-${q}.png`}); console.log(q,'open small',await small());
   console.log(q,'panel',JSON.stringify(await p.evaluate(()=>{const c=[...document.querySelectorAll('[data-testid="fx-editor-phone"] canvas,[data-testid="fx-editor-phone"] svg')].map(e=>e.getBoundingClientRect()).filter(r=>r.width>200).map(r=>Math.round(r.width)+'x'+Math.round(r.height));const sc=[...document.querySelectorAll('[data-testid="fx-editor-phone"] *')].filter(e=>e.scrollWidth>e.clientWidth+4&&/auto|scroll/.test(getComputedStyle(e).overflowX)).map(e=>e.clientWidth+'/'+e.scrollWidth);return {big:c.slice(0,5),sideways:sc.slice(0,5)}})));
   await p.getByLabel('Back to the chain').tap(); await p.waitForTimeout(700);
  }
 });
 await step('chain',async()=>{
  await p.screenshot({path:`${g}-chain.png`});
  console.log('chain',JSON.stringify(await p.evaluate(()=>{const s=document.querySelector('[data-testid="fx-chain-scroll"]');const r=s.getBoundingClientRect();return {chainTop:Math.round(r.top),chainH:Math.round(r.height),scrollH:s.scrollHeight,text:s.innerText.replace(/\n+/g,' / ').slice(0,700),head:document.querySelector('[data-testid="fx-editor-phone"]').innerText.replace(/\n+/g,' / ').slice(0,400)}})));
  console.log('chain small',await small());
  console.log('card',await p.evaluate(()=>{const s=document.querySelector('[data-testid="fx-chain-scroll"]');const c=s.querySelector('[aria-roledescription]')||s.firstElementChild.firstElementChild;const r=c.getBoundingClientRect();return Math.round(r.width)+'x'+Math.round(r.height)+' '+[...c.querySelectorAll('button,[role=slider],.knob-container')].map(b=>(b.getAttribute('aria-label')||b.title||b.textContent||'?').trim().slice(0,14)+' '+Math.round(b.getBoundingClientRect().width)+'x'+Math.round(b.getBoundingClientRect().height)).join(' | ')}));
  await p.evaluate(()=>{const s=document.querySelector('[data-testid="fx-chain-scroll"]');s.scrollTop=s.scrollHeight}); await p.waitForTimeout(300); await p.screenshot({path:`${g}-chain-end.png`});
  await p.evaluate(()=>{const s=document.querySelector('[data-testid="fx-chain-scroll"]');s.scrollTop=0});
 });
 await step('effect',async()=>{
  const c=p.locator('[data-testid="fx-chain-scroll"] [aria-roledescription]').first(); await c.tap({position:{x:120,y:14}}); await p.waitForTimeout(2000);
  await p.screenshot({path:`${g}-open-first.png`}); console.log('first open small',await small());
  console.log('first text',(await p.evaluate(()=>document.querySelector('[data-testid="fx-editor-phone"]').innerText)).replace(/\n+/g,' / ').slice(0,400));
 });
 await step('target',async()=>{
  await p.getByLabel('Back to the chain').tap().catch(()=>{}); await p.waitForTimeout(500);
  await p.locator('[data-fx-target-toggle]').first().tap(); await p.waitForTimeout(900); await p.screenshot({path:`${g}-target.png`}); console.log('target small',await small());
 });
 console.log(errs.slice(0,5));
}catch(e){console.log('ERR',String(e).slice(0,700))}finally{await b.close()}

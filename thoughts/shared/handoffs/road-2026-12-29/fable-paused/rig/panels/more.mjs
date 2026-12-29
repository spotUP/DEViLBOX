import {open,audit,MIX,DUB,D,press,shape,tab,settle} from './lib.mjs';
const show=(n,a)=>{console.log('--',n);for(const k of['controls','cut','needsDown','overlap','column','panel','pattern','scrollers'])console.log('  ',k,(typeof a[k]==='string'?a[k]:JSON.stringify(a[k])).slice(0,400))};
const {b,p}=await open(1800,1004);const X='behringer-xtouch-compact';
const shot=n=>p.screenshot({path:`${D}/m-${n}.png`});
try{
 await press(p,/open the dub deck/);await shape(p,X);await tab(p,'perform');
 await p.evaluate(async()=>{const m=await import('/src/stores/useDrumPadStore.ts');m.useDrumPadStore.getState().setDubBus({enabled:true})});await settle(p);
 show('bus on perform',await p.evaluate(audit(DUB)));await shot('buson');
 await tab(p,'bus');show('bus on bus',await p.evaluate(audit(DUB)));await shot('buson-bus');await tab(p,'perform');
 for(const [w,h]of[[1440,900]]){await p.setViewportSize({width:w,height:h});await settle(p);show('xt '+w,await p.evaluate(audit(DUB)));
 console.log(await p.evaluate(()=>{const c=document.querySelector('input[title*="Ch 1 dry"]').closest('.rounded');return [...c.querySelectorAll('*')].map(e=>{const r=e.getBoundingClientRect();return e.tagName+'.'+(e.className.baseVal??e.className).toString().slice(0,34)+' '+(e.title||'').slice(0,12)+[r.left,r.top,r.right,r.bottom].map(x=>x.toFixed(0))}).slice(0,60).join('\n')}).then(s=>w==1440?s:''));await shot('xt'+w);}
 for(const t of process.argv.slice(2)){await p.evaluate(async t=>{const m=await import('/src/stores/useThemeStore.ts');m.useThemeStore.getState().setTheme(t)},t);
  for(const [w,h]of[[1800,1004],[1440,900]]){await p.setViewportSize({width:w,height:h});await settle(p);
  show(t+' deck '+w,await p.evaluate(audit(DUB)));await shot(t+'-deck'+w);await press(p,/open the mixer/);show(t+' mixer '+w,await p.evaluate(audit(MIX)));await shot(t+'-mixer'+w);await press(p,/open the dub deck/)}}
}catch(e){console.log('ERR',e.message);await shot('err')}finally{await b.close()}

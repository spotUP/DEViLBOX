import {open,audit,MIX,DUB,D,press,shape,tab,settle} from './lib.mjs';
const [tag,...sizes]=process.argv.slice(2);const theme=process.env.THEME;
const show=(n,a)=>{console.log('--',n);for(const[k,v]of Object.entries(a))console.log('  ',k,typeof v==='string'?v:JSON.stringify(v))};
let S;for(const z of sizes){const [w,h]=z.split('x').map(Number);if(!S)S=await open(w,h,{touch:w<500});const {b,p,errs}=S;await p.setViewportSize({width:w,height:h});if(theme)await p.evaluate(async t=>{const m=await import('/src/stores/useThemeStore.ts');m.useThemeStore.getState().setTheme(t)},theme);await settle(p);
 const shot=n=>p.screenshot({path:`${D}/${tag}-${z}-${n}.png`});
 try{ console.log('=====',z); await shot('closed');
  console.log(await press(p,/open the mixer|^mixer\||\|mixer$/)); show('mixer',await p.evaluate(audit(MIX))); await shot('mixer');
  if(w<500) {await p.keyboard.press('Escape');await p.waitForTimeout(800)}
  console.log(await press(p,/open the dub deck|\|dub deck$/));
  await tab(p,'perform');for(const s of ['generic','behringer-xtouch-compact']){await shape(p,s);show('dub '+s,await p.evaluate(audit(DUB)));await shot('dub-'+s.slice(0,8))}
  await tab(p,'bus');show('dub bus',await p.evaluate(audit(DUB)));await shot('dub-bus');console.log('wide',await p.evaluate(()=>{const d=document.querySelector('[data-testid="dub-deck-tabs"]').parentElement.parentElement;const r=d.getBoundingClientRect().left+d.clientWidth;return [...d.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>r-7).map(e=>e.tagName+'.'+(e.className+'').slice(0,60)+' '+(e.getBoundingClientRect().right|0)).slice(0,8)}));
  await tab(p,'eq');show('dub eq',await p.evaluate(audit(DUB)));await shot('dub-eq');
 }catch(e){console.log('ERR',e.message);await shot('err')}
 await press(p,/close the dub deck/);}
await S.b.close();

import {open,D,audit,shot} from './lib.mjs';
const [w,h,tag='p']=process.argv.slice(2); const {b,p,errs}=await open(+w,+h); const n=`${tag}-${w}x${h}`; const wait=ms=>p.waitForTimeout(ms);
const info=()=>p.evaluate(()=>{const nav=document.querySelector('nav[aria-label=Views]')?.getBoundingClientRect();const rows=[...document.querySelectorAll('[data-file-row]')];const names=[...document.querySelectorAll('[data-file-name]')];
  return JSON.stringify({rows:rows.length,cutNames:names.filter(e=>e.scrollWidth>e.clientWidth+1).length,nameW:names.slice(0,3).map(e=>e.clientWidth),rowH:[...new Set(rows.map(e=>Math.round(e.getBoundingClientRect().height)))].slice(0,6),
   bad:[...document.querySelectorAll('.dialog-screen button')].filter(b=>{const r=b.getBoundingClientRect();if(r.width<1)return false;let sc=false;for(let x=b.parentElement;x;x=x.parentElement){const s=getComputedStyle(x);if(/(auto|scroll)/.test(s.overflowY)&&x.scrollHeight>x.clientHeight+2){sc=true;break}}return !sc&&(r.bottom>(nav?nav.top:innerHeight)+1||r.right>innerWidth+1||r.left<-1)}).map(b=>(b.getAttribute('aria-label')||b.textContent).trim().slice(0,18)),
   small:[...document.querySelectorAll('.dialog-screen button')].filter(b=>{const r=b.getBoundingClientRect();return r.width>1&&r.height<40}).map(b=>(b.getAttribute('aria-label')||b.title||b.textContent).trim().slice(0,16)+' '+Math.round(b.getBoundingClientRect().height))})});
const click=(re,scope='body')=>p.evaluate(([re,scope])=>{const r=new RegExp(re);const b=[...document.querySelectorAll(scope+' button')].find(b=>b.getBoundingClientRect().width>1&&r.test(b.textContent.trim()));b?.click();return !!b},[re,scope]);
try{
 await click('^Browse$','nav[aria-label=Views]'); await wait(1500); await shot(p,`${n}-browse-top`); console.log('top',await info());
 // open the songs folder, then a format folder with long names
 await p.evaluate(()=>{const r=[...document.querySelectorAll('[data-file-row]')].find(e=>/^songs/.test(e.textContent.trim()));r?.click()}); await wait(1500);
 await shot(p,`${n}-browse-songs`); console.log('songs',await info());
 await p.evaluate(()=>{const r=[...document.querySelectorAll('[data-file-row]')].find(e=>/^devilbox/.test(e.textContent.trim()));r?.scrollIntoView({block:'center'});r?.click()}); await wait(1500);
 await shot(p,`${n}-browse-files`); console.log('files',await info());
 console.log('names',await p.evaluate(()=>[...document.querySelectorAll('[data-file-name]')].slice(0,6).map(e=>e.textContent+'|'+Math.round(e.getBoundingClientRect().height)).join(' ; ')));
 await click('^Online$'); await wait(1500); await shot(p,`${n}-browse-online`); console.log('online',await info());
 await p.keyboard.press('Escape'); await wait(500);
 // notice
 await p.evaluate(async()=>{const m=await import('/src/stores/useNotificationStore.ts');m.notify.success('Saved and downloaded duty_cycle.dbx');m.notify.warning('The sound may break up: the computer cannot calculate the audio in time.')}); await wait(600);
 await shot(p,`${n}-notice`); console.log('toasts',await p.evaluate(()=>[...document.querySelectorAll('[data-ui=toast]')].map(e=>{const r=e.getBoundingClientRect();return [r.left|0,r.top|0,r.right|0,r.bottom|0]}).join(' ; ')));
 console.log(errs.slice(0,5));
}catch(e){console.log('ERR',String(e).slice(0,600)); await shot(p,n+'-ERR')}finally{await b.close()}

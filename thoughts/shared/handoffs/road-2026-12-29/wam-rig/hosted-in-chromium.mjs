import http from 'node:http';import {readFileSync,existsSync} from 'node:fs';import {join,extname} from 'node:path';import {createRequire} from 'node:module';
const W=process.cwd();const {chromium}=createRequire(join(W,'package.json'))('playwright');
const T={'.js':'text/javascript','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.webp':'image/webp','.wav':'audio/wav','.html':'text/html'};
const miss=[];const srv=http.createServer((q,r)=>{const u=decodeURIComponent(q.url.split('?')[0]);if(u==='/'){r.setHeader('content-type','text/html');r.end('<body></body>');return;}
 const f=u.startsWith('/host/')?join(import.meta.dirname,'host',u.slice(6)):join(W,'public',u);if(!existsSync(f)){miss.push(u);r.statusCode=404;r.end();return;}r.setHeader('content-type',T[extname(f)]??'application/octet-stream');r.end(readFileSync(f));}).listen(5391);
const b=await chromium.launch({headless:true,args:['--mute-audio']});const p=await b.newPage({viewport:{width:900,height:420}});const reqs=[];p.on('request',q=>reqs.push(q.url()));p.on('pageerror',e=>console.log('PAGEERROR',e.message));
await p.goto('http://localhost:5391/');
for(const [name,url] of [['vox','/wam/GuitarAmpSim60s/index.js'],['disto','/wam/disto_machine/src/index.js']]){
 const res=await p.evaluate(async(url)=>{const {default:host}=await import('/host/initializeWamHost.js');const {default:P}=await import(url);
  const ctx=new OfflineAudioContext(2,48000*3,48000);const [gid]=await host(ctx);const inst=await P.createInstance(gid,ctx);const n=inst.audioNode;
  const osc=new OscillatorNode(ctx,{frequency:220,type:'sawtooth'});const g=new GainNode(ctx,{gain:.1});osc.connect(g).connect(n);n.connect(ctx.destination);osc.start();
  await new Promise(r=>setTimeout(r,1500));const gui=await inst.createGui();document.body.replaceChildren(gui);await new Promise(r=>setTimeout(r,1200));
  const params=Object.keys(await n.getParameterInfo());
  const buf=await ctx.startRendering();const d=buf.getChannelData(0).slice(96000);return {params,rms:20*Math.log10(Math.sqrt(d.reduce((s,v)=>s+v*v,0)/d.length)),in:20*Math.log10(.1/Math.sqrt(3)),values:n.getParamsValues?.()};},url).catch(e=>({error:e.message}));
 console.log(name,JSON.stringify(res));await p.screenshot({path:join(process.env.OUT??'/tmp',name+'.png')});}
console.log('missing',miss.filter(x=>x!=='/favicon.ico'));console.log('foreign',reqs.filter(u=>!/^(http:\/\/localhost:5391\/|blob:|data:)/.test(u)));console.log(reqs.filter(u=>/wam/.test(u)).length,'requests');
await b.close();srv.close();

import {readFileSync,writeFileSync} from 'node:fs';
const P=process.env.WAM_EXAMPLES+'/packages/obxd/';
const scope={};globalThis.webAudioModules={getModuleScope:()=>scope};
const load=async f=>{const s=readFileSync(P+f,'utf8').replace(/export default\s+(\w+);?/,'globalThis.__x=$1;');(0,eval)(s);globalThis.__x('m');};
await load('wasm/obxd.wasm.js');await load('wasm/obxd.emsc.js');await new Promise(r=>setTimeout(r,500));
export const WAM=scope.OBXD;WAM.port={postMessage(){}};
export function make(sr=48000){const w=(n,r,a)=>WAM.cwrap(n,r,a);const inst=w('createModule','number',[])();w('wam_init',null,['number','number','number','string'])(inst,128,sr,'');
const bus=WAM._malloc(8),ob=WAM._malloc(8),L=WAM._malloc(512),R=WAM._malloc(512);WAM.setValue(bus,0,'i32');WAM.setValue(bus+4,ob,'i32');WAM.setValue(ob,L,'i32');WAM.setValue(ob+4,R,'i32');
const midi=w('wam_onmidi',null,['number','number','number','number']),proc=w('wam_onprocess','number',['number','number','number']),par=w('wam_onparam',null,['number','number','number']);
return {midi:(a,b,c)=>midi(inst,a,b,c),param:(k,v)=>par(inst,k,v),run(n){const o=[new Float32Array(n*128),new Float32Array(n*128)];for(let i=0;i<n;i++){proc(inst,bus,0);o[0].set(WAM.HEAPF32.subarray(L/4,L/4+128),i*128);o[1].set(WAM.HEAPF32.subarray(R/4,R/4+128),i*128);}return o;}};}
export function harm(x,f0,sr,n=12){const N=32768,s=x.length-N;const a=[];for(let h=1;h<=n;h++){let re=0,im=0;for(let i=0;i<N;i++){const w=.5-.5*Math.cos(2*Math.PI*i/N);re+=w*x[s+i]*Math.cos(2*Math.PI*f0*h*i/sr);im+=w*x[s+i]*Math.sin(2*Math.PI*f0*h*i/sr);}a.push(20*Math.log10(Math.hypot(re,im)*4/N+1e-9));}return a.map(v=>v.toFixed(1)).join(' ');}
export const rms=(x,a,b)=>(20*Math.log10(Math.sqrt(x.slice(a,b).reduce((s,v)=>s+v*v,0)/(b-a))+1e-9)).toFixed(1);

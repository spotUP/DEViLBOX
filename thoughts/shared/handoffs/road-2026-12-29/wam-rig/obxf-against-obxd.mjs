import {make,harm,rms} from './obxd-engine.mjs';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';
const R=process.cwd()+'/public/obxf/';const src=readFileSync(R+'OBXf.js','utf8');
globalThis.WorkerGlobalScope=globalThis.WorkerGlobalScope??globalThis.constructor;globalThis.self??=globalThis;self.location??={href:''};
const ps={...process.versions};const cm=new Function(src.replace(/import\.meta\.url/g,"'http://x/y.js'").replace(/export default.*$/s,'')+';return createOBXfModule;')();
let mem;const oi=WebAssembly.instantiate;WebAssembly.instantiate=async(...a)=>{const r=await oi(...a);for(const v of Object.values((r.instance||r).exports))if(v instanceof WebAssembly.Memory)mem=v;return r;};
const M=await cm({wasmBinary:readFileSync(R+'OBXf.wasm')});
const names=readFileSync(process.cwd()+'/src/engine/vstbridge/obxfParams.ts','utf8').match(/OBXF_PARAMETER_ORDER = \[(.*?)\]/s)[1].match(/'(\w+)'/g).map(s=>s.slice(1,-1));
function obxf(p,note,n,off=0){const s=new M.OBXfSynth();s.initialize(48000);for(const[k,v]of Object.entries(p)){const i=names.indexOf(k);if(i<0)throw k;s.setParameter(i,v);}const a=M._malloc(512),b=M._malloc(512);const o=[new Float32Array(n*128),new Float32Array(n*128)];const run=(m,q)=>{for(let i=0;i<m;i++){s.process(a,b,128);const F=new Float32Array(mem.buffer);q?.[0].set(F.subarray(a/4,a/4+128),i*128);q?.[1].set(F.subarray(b/4,b/4+128),i*128);}};run(50);s.noteOn(note,100);run(n,o);return o;}
const show=(t,o)=>console.log(t.padEnd(8),harm(o[0],110,48000,10),'| att',rms(o[0],0,2400),rms(o[0],4800,9600),'end',rms(o[0],64000,96000),rms(o[1],64000,96000));
const x=make();x.run(50);x.midi(0x90,57,100);show('obxd',x.run(750));
show('def',obxf({},57,750));
const P={Osc1Pitch:0,Osc2Pitch:0,Osc2Detune:.4,Osc1Mix:1,Osc2Mix:1,FilterCutoff:.5,Polyphony:1,AmpEnvSustain:1,FilterEnvSustain:0,EnvelopeSlop:.3,FilterSlop:.3,LevelSlop:.3,PortamentoSlop:.3};
show('map',obxf(P,57,750));show('map.5',obxf({...P,Osc1Pitch:.5,Osc2Pitch:.5},57,750));show('noDet',obxf({...P,Osc2Detune:0},57,750));
export {obxf,P,show,make,rms,harm};

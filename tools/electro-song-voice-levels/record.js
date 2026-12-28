// Voice levels of Duty Cycle, step 1 of 3: run in the app page (evaluate_script) with the song loaded and stopped at position 0, then play the whole song.
// It taps every voice strip, the shared synth bus (the chips sound there) and the mix before the limiter, and keeps a K-weighted 400 ms power every 200 ms.
(async()=>{const T=(await import('/src/engine/ToneEngine.ts')).getToneEngine();
const tr=(await import('/src/stores/useTransportStore.ts')).useTransportStore,tk=(await import('/src/stores/useTrackerStore.ts')).useTrackerStore;
if(window.__vl){clearInterval(window.__vl.timer);for(const d of window.__vl.undo)try{d()}catch{}}
const ctx=T.masterInput.context.rawContext,sr=ctx.sampleRate,undo=[];
const bq=(b0,b1,b2,a1,a2)=>({b0,b1,b2,a1,a2});
const shelf=(()=>{const f0=1681.974450955533,G=3.999843853973347,Q=0.7071752369554196,K=Math.tan(Math.PI*f0/sr),Vh=Math.pow(10,G/20),Vb=Math.pow(Vh,0.4996667741545416),a0=1+K/Q+K*K;return bq((Vh+Vb*K/Q+K*K)/a0,2*(K*K-Vh)/a0,(Vh-Vb*K/Q+K*K)/a0,2*(K*K-1)/a0,(1-K/Q+K*K)/a0)})();
const high=(()=>{const f0=38.13547087602444,Q=0.5003270373238773,K=Math.tan(Math.PI*f0/sr),a0=1+K/Q+K*K;return bq(1,-2,1,2*(K*K-1)/a0,(1-K/Q+K*K)/a0)})();
const N=Math.round(sr*0.4),W=4096,buf=new Float32Array(32768);
const kms=(an)=>{an.getFloatTimeDomainData(buf);let x1=0,x2=0,y1=0,y2=0,u1=0,u2=0,v1=0,v2=0,e=0,pk=0;const s=shelf,h=high;
 for(let i=32768-N-W;i<32768;i++){const x=buf[i];const y=s.b0*x+s.b1*x1+s.b2*x2-s.a1*y1-s.a2*y2;x2=x1;x1=x;y2=y1;y1=y;const v=h.b0*y+h.b1*u1+h.b2*u2-h.a1*v1-h.a2*v2;u2=u1;u1=y;v2=v1;v1=v;if(i>=32768-N){e+=v*v;const a=x<0?-x:x;if(a>pk)pk=a}}return [e/N,pk]};
const tap=(node)=>{const sp=ctx.createChannelSplitter(2),a=[ctx.createAnalyser(),ctx.createAnalyser()];a.forEach((x,i)=>{x.fftSize=32768;sp.connect(x,i)});node.connect(sp);undo.push(()=>node.disconnect(sp));return a};
const names=['arp','vox','throat','sam','copy','paul','reader','tutor','vera','mia','abel','kid','pre','mix','synth','tracker'];
const nodes=[];for(let i=4;i<16;i++)nodes.push(T.getChannelOutputByIndex(i).channel);nodes.push(T.masterEffectsInput,T.exportTap,T.synthBus,T.masterInput);
const taps=nodes.map(tap);
// 5 ms envelopes of Sam and Sam Two: full band and first difference (the T burst is high)
const F=Math.round(sr*0.005),fine={};const mute=ctx.createGain();mute.gain.value=0;mute.connect(ctx.destination);undo.push(()=>mute.disconnect());
for(const [name,i] of [['sam',3],['copy',4]]){const sp=ctx.createScriptProcessor(4096,2,1);const o={t0:null,full:[],diff:[],acc:0,accd:0,n:0,last:0};fine[name]=o;
 sp.onaudioprocess=(ev)=>{if(o.t0===null)o.t0=ev.playbackTime;const L=ev.inputBuffer.getChannelData(0),R=ev.inputBuffer.getChannelData(1);for(let k=0;k<L.length;k++){const x=L[k]+R[k],d=x-o.last;o.last=x;o.acc+=x*x;o.accd+=d*d;if(++o.n===F){o.full.push(o.acc/F);o.diff.push(o.accd/F);o.acc=o.accd=o.n=0}}};
 nodes[i].connect(sp);sp.connect(mute);undo.push(()=>{nodes[i].disconnect(sp);sp.disconnect();sp.onaudioprocess=null})}
const rows=[];const t0=performance.now();
const timer=setInterval(()=>{if(performance.now()-t0>170000){clearInterval(timer);return}
 const r=[+ctx.currentTime.toFixed(3),tk.getState().currentPositionIndex,tr.getState().currentRow];
 for(const [l,rr] of taps){const a=kms(l),b=kms(rr);r.push(a[0]+b[0],Math.max(a[1],b[1]))}rows.push(r)},200);
window.__vl={timer,undo,rows,fine,names,sr,F};return JSON.stringify({ok:1,sr,state:ctx.state,pos:tk.getState().currentPositionIndex,name:tk.getState().patterns?.length})})()

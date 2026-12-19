// TFMX own-row layout over every demo song (public/data/songs/tfmx): nice -n 19 npx tsx tools/tfmx-own-rows-check.ts
// Counts what must be 0: commands hidden (hidden), delay entries (delays), columns whose rows are out of tick order
// or whose padding holds a command (badOrder), and note cells on a row whose tick is not a tick the step's track
// walk (tfmxTrackTiming, the replayer's rules, from the pattern's start) runs that command at (notesOffTick;
// steps with a track held over from the step before are not walked: heldSteps).
// The check against the real decoder is src/engine/tfmx/__tests__/tfmxOwnRowsMatchDecoder.test.ts.
import { readFileSync, readdirSync } from 'node:fs';
import { parseTFMXFile, tfmxTrackTiming } from '../src/lib/import/formats/TFMXParser';
const d=new URL('../public/data/songs/tfmx/', import.meta.url).pathname;
let songs=0,errs=0,notes=0,hidden=0,delays=0,cols=0,colsOwnLen=0,pats=0,rows=0,maxRows=0,zeroLen=0,stepsWithZero=0,fill=0,badOrder=0,notesOffTick=0,notesWalked=0,heldSteps=0;
const lens:number[]=[];
for (const f of readdirSync(d).filter(x=>x.startsWith('mdat.')).sort()) { try {
  const raw=new Uint8Array(readFileSync(d+f));
  const s=parseTFMXFile(raw.buffer.slice(0) as ArrayBuffer,f); const n=s.tfmxNative!; songs++;
  hidden+=n.gridHiddenStacks??-1e6;
  delays+=n.gridDelays?.reduce((a:number,x:number[])=>a+(x?.length??0),0)??0;
  s.patterns.forEach((p,pi)=>{ pats++; rows+=p.length; maxRows=Math.max(maxRows,p.length); lens.push(p.length);
    const end=n.gridStepTicks![pi]; let z=0;
    const entry=n.tracksteps.find(t=>t.stepIndex===n.gridSteps[pi]); const at=new Set<string>();
    for(const v of entry?.voices??[]) if(v.patternNum>=0&&v.patternNum<n.patternPointers.length){ const runs=tfmxTrackTiming(raw,n.patternPointers,n.patternPointers[v.patternNum]).runs; for(let i=0;i<runs.length;i+=2) at.add(runs[i]+':'+runs[i+1]); }
    const held=!entry||entry.voices.some(v=>v.isHold); if(held) heldSteps++;
    p.channels.forEach((c,ch)=>{ const t=n.gridChannelRowTicks![pi][ch]; cols++;
      if(c.ownRows!==t.length) badOrder++;
      if(t.length!==p.length) colsOwnLen++;
      for(let r=0;r<t.length;r++){ if(r>0&&t[r]<t[r-1]) badOrder++; if(t[r]>=end&&end>0) {zeroLen++;z++;}
        const cell=c.rows[r]; const o=s.uadePatternLayout!.getCellFileOffset!(pi,r,ch); if(o<0) fill++;
        if(cell.note>0&&cell.note<97){ notes++; if(!held&&o>=0){ notesWalked++; if(!at.has(o+':'+t[r])) notesOffTick++; } } }
      for(let r=t.length;r<p.length;r++) if(s.uadePatternLayout!.getCellFileOffset!(pi,r,ch)>=0) badOrder++;
    }); if(z)stepsWithZero++; });
  if(['mdat.hbtitle','mdat.rocknroll','mdat.turrican_bonus','mdat.m.u.d.s-2'].includes(f)) console.log(f,'S',n.gridTicksPerRow,'patterns',s.patterns.length,'rows',s.patterns.map(p=>p.length).slice(0,12).join(','), 'ch rows p1', n.gridChannelRowTicks![Math.min(1,s.patterns.length-1)].map(t=>t.length).join(','));
} catch(e){errs++;console.log(f,'ERR',String((e as Error).stack).slice(0,300));} }
lens.sort((a,b)=>a-b);
console.log({songs,errs,notes,hidden,delays,cols,colsOwnLen,pats,rows,maxRows,medianRows:lens[lens.length>>1],p95:lens[Math.floor(lens.length*.95)],zeroLen,stepsWithZero,fill,badOrder,notesWalked,notesOffTick,heldSteps});

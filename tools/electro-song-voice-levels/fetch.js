// Step 2 of 3: run in the page after the song has played; removes the taps and returns the recording. Save the result as a .json file.
(async()=>{const v=window.__vl;clearInterval(v.timer);for(const d of v.undo)try{d()}catch(e){}v.undo=[];
const q=x=>x<=1e-12?-120:+(10*Math.log10(x)).toFixed(1);
return JSON.stringify({names:v.names,sr:v.sr,F:v.F,rows:v.rows.map(r=>r.map((x,i)=>i<3?x:(i%2?q(x):+x.toFixed(3)))),fine:Object.fromEntries(Object.entries(v.fine).map(([k,o])=>[k,{t0:o.t0,full:o.full.map(q),diff:o.diff.map(q)}]))})})()

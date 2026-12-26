/**
 * Runs inside a DEViLBOX dev page (not in Node): opens a module through the app's own loader, replaces its sample
 * instruments by the softsynth patches of specs/<song>.mjs, saves the song as .dbx and records it through the app's
 * own engine (the export tap, before master volume and mute, so nothing sounds). Everything goes back to serve.mjs.
 *   const r = await import('http://localhost:5198/app.js'); r.start('lickaget', 'synth' | 'original' | 'synth-4' | 'original-4')
 * start() returns at once; the state is in window.__riddim, and <song>-<mode>.json arrives when it is done.
 */
const HOME = new URL(import.meta.url).origin;
const app = (p) => import(/* @vite-ignore */ location.origin + p);
const put = (name, body) => fetch(`${HOME}/out/${encodeURIComponent(name)}`, { method: 'PUT', body });

export function start(song, mode, seconds) {
  window.__riddim = { song, mode, state: 'running' };
  run(song, mode, seconds).then((r) => { window.__riddim = { ...r, state: 'done' }; return put(`${song}-${mode}.json`, JSON.stringify(r)); })
    .catch((e) => { window.__riddim = { song, mode, state: 'failed', error: String(e?.stack ?? e) }; return put(`${song}-${mode}.json`, JSON.stringify(window.__riddim)); });
  return 'started';
}

async function run(song, mode, seconds) {
  // 'synth-4' and 'original-4': instrument 4 alone, every other instrument silent (no .dbx is saved).
  const [kind, only] = mode.split('-');
  window.__riddim.step = 'fetch';
  const spec = await (await fetch(`${HOME}/spec/${song}`)).json();
  const bytes = await (await fetch(`${HOME}/mod/${song}${only ? `?only=${only}` : ''}`)).arrayBuffer();
  window.__riddim.step = 'imports';
  const { loadFile } = await app('/src/lib/file/UnifiedFileLoader.ts');
  const { useInstrumentStore } = await app('/src/stores/useInstrumentStore.ts');
  const { useTrackerStore } = await app('/src/stores/useTrackerStore.ts');
  const { useAudioStore } = await app('/src/stores/useAudioStore.ts');
  const { captureLiveSong, audioBufferToWav } = await app('/src/lib/export/audioExport.ts');
  useAudioStore.getState().setMasterMuted(true);
  // No startup jingle and no start dialog: a song load waits for both, and the jingle would be in the recording.
  const { useUIStore } = await app('/src/stores/useUIStore.ts');
  window.__riddim.step = 'load';
  // The start dialog can open after this script starts, so it is closed again until the song is in.
  const quiet = () => { useUIStore.getState().setStartupJingleStage('off'); useUIStore.getState().closeModal(); };
  quiet();
  const closing = setInterval(quiet, 300);
  const loaded = await loadFile(new File([bytes], `${song}.mod`), {}).finally(() => clearInterval(closing));
  window.__riddim.step = 'loaded';
  const store = useInstrumentStore.getState;
  const before = store().instruments.map((i) => ({ id: i.id, name: i.name, type: i.synthType }));
  // The loader hands the instruments over in a later task.
  await new Promise((ok) => setTimeout(ok, 1500));
  if (kind === 'synth') {
    // What Save as .dbx does (exportSong): a project holds any instrument, a MOD only samples.
    const { useFormatStore } = await app('/src/stores/useFormatStore.ts');
    useFormatStore.getState().setProjectDocument(true);
    for (const [n, config] of Object.entries(spec.instruments)) {
      if (only && n !== only) continue;
      if (!store().instruments.some((i) => i.id === Number(n))) throw new Error(`no instrument ${n} in the loaded song`);
      store().updateInstrument(Number(n), config, true);
      const now = store().instruments.find((i) => i.id === Number(n));
      if (now.synthType !== config.synthType) throw new Error(`instrument ${n} stayed ${now.synthType}`);
    }
    if (spec.pans) useTrackerStore.setState((s) => { s.patterns.forEach((p) => p.channels.forEach((c, k) => { if (spec.pans[k] !== undefined) c.pan = spec.pans[k]; })); });
    const { songDbxBytes } = await app('/src/lib/export/exporters.ts');
    if (!only) await put(`${song}.dbx`, songDbxBytes().bytes);
  }
  window.__riddim.step = 'record';
  const buffer = await captureLiveSong({ durationSec: seconds, maxDurationSec: 150 });
  await put(`${song}-${mode}.wav`, audioBufferToWav(buffer));
  const stat = (c) => { const x = buffer.getChannelData(c); let p = 0, e = 0; for (const v of x) { p = Math.max(p, Math.abs(v)); e += v * v; } return { peak: p, rms: Math.sqrt(e / x.length) }; };
  return { song, mode, loaded: loaded?.success, seconds: buffer.duration, left: stat(0), right: stat(buffer.numberOfChannels > 1 ? 1 : 0), before,
    after: store().instruments.map((i) => ({ id: i.id, name: i.name, type: i.synthType })) };
}

import { readFileSync, writeFileSync } from 'fs';
import { packDosRad, packDosA2m, packDosAdl, adlTuneExt, adlPlayerFile } from '../../../src/lib/export/dos/dosRadExport';
const [, , song, out, title, author] = process.argv;
const driver = (name: string) => readFileSync(new URL(`../../../public/dos/${name}`, import.meta.url));
const tune = readFileSync(song), text = { title, author }, ext = adlTuneExt(song);
writeFileSync(out, ext ? packDosAdl(driver(adlPlayerFile(ext)), tune, ext, text, ext === 'rol' ? driver('standard.bnk') : undefined)
  : /\.a2[mt]$/i.test(song) ? packDosA2m(driver('a2mplay.exe'), tune, text) : packDosRad(driver('radplay.com'), tune, text));

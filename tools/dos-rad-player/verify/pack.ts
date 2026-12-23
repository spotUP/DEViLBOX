import { existsSync, readFileSync, writeFileSync } from 'fs';
import { basename, dirname, join } from 'path';
import { packDosRad, packDosA2m, packDosAdl, adlTuneExt, adlPlayerFile, sciPatchName } from '../../../src/lib/export/dos/dosRadExport';
const [, , song, out, title, author] = process.argv;
const driver = (name: string) => readFileSync(new URL(`../../../public/dos/${name}`, import.meta.url));
const patch = join(dirname(song), sciPatchName(basename(song)));
const bank = (ext: string) => ext === 'rol' ? driver('standard.bnk') : ext === 'ksm' ? driver('insts.dat') : ext === 'sci' && existsSync(patch) ? readFileSync(patch)
  : ext === 'adl' || ext === 'sig' ? new Uint8Array([Number(process.env.SUBSONG ?? 0)]) : undefined;
const tune = readFileSync(song), text = { title, author }, ext = adlTuneExt(song);
writeFileSync(out, ext ? packDosAdl(driver(adlPlayerFile(ext)), tune, ext, text, bank(ext))
  : /\.a2[mt]$/i.test(song) ? packDosA2m(driver('a2mplay.exe'), tune, text) : packDosRad(driver('radplay.com'), tune, text));

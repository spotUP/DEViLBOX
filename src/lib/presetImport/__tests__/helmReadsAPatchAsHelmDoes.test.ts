/**
 * The shipped drawn editor of Helm holds Helm's own patch loader (LoadSave::varToState) and the factory patches. Each
 * of the 274 is loaded there and read by the app's importer from the shipped archive: every value has to agree, those
 * of the nine patches of older versions too, whose settings Helm changes on the way.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { HELM_PARAM_RANGES, HELM_UI_PARAM_NAMES } from '../tables/helmParams';
import * as helm from '../parsers/helm';

const HELM = resolve(__dirname, '../../../../public/helm');
interface HelmUI {
  _helm_ui_init(): void; _helm_ui_tick(): void; _helm_ui_set_program(p: number): void; _helm_ui_get_param(i: number): number;
  _helm_ui_get_program_count(): number; _helm_ui_get_program_name(p: number): number; UTF8ToString(at: number): string;
}

it('every value of every factory patch is the one Helm loads', async () => {
  const create = new Function('process', `${readFileSync(resolve(HELM, 'HelmUI.js'), 'utf8')}\nreturn createHelmUIModule;`)() as (o: object) => Promise<HelmUI>;
  const m = await create({ wasmBinary: readFileSync(resolve(HELM, 'HelmUI.wasm')), print: () => {}, printErr: () => {} });
  m._helm_ui_init();
  await new Promise((done) => { setTimeout(done, 700); }); // Helm ignores a program change right after its start
  const programs = Array.from({ length: m._helm_ui_get_program_count() }, (_, p) => m.UTF8ToString(m._helm_ui_get_program_name(p)));
  const { archives } = JSON.parse(readFileSync(resolve(HELM, 'patches/index.json'), 'utf8')) as { archives: { file: string; patches: string[] }[] };
  const different: string[] = [];
  let compared = 0;
  for (const { file, patches } of archives) {
    const zip = await JSZip.loadAsync(readFileSync(resolve(HELM, 'patches', file)));
    for (const path of patches) {
      const program = programs.indexOf(path.split('/').pop()!);
      expect(program, path).toBeGreaterThanOrEqual(0);
      m._helm_ui_set_program(program);
      m._helm_ui_tick();
      const parameters = helm.parse(await zip.file(`patches/${path}.helm`)!.async('uint8array'), `${path}.helm`)[0].config.parameters as Record<string, number>;
      HELM_UI_PARAM_NAMES.forEach((name, i) => {
        const [min, max] = HELM_PARAM_RANGES[name];
        compared++;
        if (Math.abs(m._helm_ui_get_param(i) - (parameters[name] - min) / (max - min)) > 1e-4) different.push(`${path}: ${name}`);
      });
    }
  }
  expect(different).toEqual([]);
  expect(compared).toBe(274 * HELM_UI_PARAM_NAMES.length);
}, 120000);

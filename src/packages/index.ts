/**
 * The packages of this build: one folder each, one line here. The core never imports a package by name; it asks
 * SynthRegistry (packageOf, packages), which registers this list.
 *
 * What stands here is loaded at start: names, tables, help and a thin class that fetches its engine on use. The
 * editor and the drawn panel are separate chunks (loadControls, loadPanel).
 *
 * A written list, not import.meta.glob: scripts under tools/ run parts of src/ in plain Node, which has no glob.
 */
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { faustFlutePackage } from './faust-flute';
import { minimoogPackage } from './lemus-minimoog';
import { proOnePackage } from './lemus-proone';
import { tr808Package } from './lemus-tr808';
import { tr909Package } from './lemus-tr909';
import { tr606Package } from './lemus-tr606';
import { tr707Package } from './lemus-tr707';
import { drumulatorPackage } from './lemus-drumulator';
import { sp12Package } from './lemus-sp12';
import { hr16Package, hr16bPackage } from './lemus-hr16';
import { ry30Package } from './lemus-ry30';
import { r100Package } from './lemus-r100';
import { matrix1000Package } from './matrix1000';
import { oberheimDmxPackage } from './oberheim-dmx';
import { retroDx7Package } from './retrodx7';
import { tinySynthPackage } from './tiny-synth';

export const SYNTH_PACKAGES: readonly SynthPackage[] = [proOnePackage, minimoogPackage, tr808Package, tr909Package, tr606Package, tr707Package, drumulatorPackage, sp12Package, hr16Package, hr16bPackage, ry30Package, r100Package, matrix1000Package, retroDx7Package, oberheimDmxPackage, tinySynthPackage, faustFlutePackage];

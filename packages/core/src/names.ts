import type { Rng } from './rng';
import type { ResourceClass } from './resources';

/** Original syllable tables — no real-world trademarks or franchise names. */
const STEMS = [
  'Thal', 'Vor', 'Kess', 'Bru', 'Drav', 'Elm', 'Fyr', 'Gorm', 'Hesp', 'Ith',
  'Jor', 'Kald', 'Lorn', 'Mor', 'Nyx', 'Orv', 'Pyr', 'Quel', 'Ryn', 'Skar',
  'Tor', 'Ulv', 'Vex', 'Wren', 'Xan', 'Yor', 'Zeph', 'Bral', 'Cind', 'Dus',
  'Esk', 'Feld', 'Galb', 'Harn', 'Jask', 'Kriv', 'Lumen', 'Marn', 'Nim', 'Oss',
  'Pell', 'Rusk', 'Sable', 'Tarn', 'Umber', 'Veld', 'Wick', 'Zorn', 'Cair', 'Loam',
  'Slate', 'Basal', 'Mica', 'Pyre', 'Cobalt', 'Tallow', 'Resin', 'Brine', 'Etch', 'Quill',
] as const;

const SUFFIXES: Record<ResourceClass, readonly string[]> = {
  ore: ['ite', 'ium', 'ide', 'alt', 'stone', 'ore'],
  crystal: ['spar', 'shard', 'glass', 'lume', 'ite', 'quartz'],
  liquid: ['ol', 'ine', 'ic', 'brine', 'flux', 'ether'],
  gas: ['ene', 'yl', 'air', 'vapor', 'fume', 'mist'],
  biomass: ['root', 'moss', 'bloom', 'fiber', 'spore', 'bark'],
};

export function generateResourceName(rng: Rng, resourceClass: ResourceClass): string {
  const stem = rng.pick(STEMS);
  const suffixes = SUFFIXES[resourceClass];
  const suffix = rng.pick(suffixes);
  return `${stem}${suffix}`;
}

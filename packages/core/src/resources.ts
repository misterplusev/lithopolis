import { makeRng } from './rng';
import { generateResourceName } from './names';

export const WORLD_SEED = 'lithopolis-genesis-v1';

export const STAT_KEYS = [
  'purity',
  'density',
  'bond',
  'conductivity',
  'thermal',
  'corrosion',
  'hardness',
] as const;

export type StatKey = (typeof STAT_KEYS)[number];

export const STAT_LABELS: Record<StatKey, string> = {
  purity: 'Purity',
  density: 'Density',
  bond: 'Bond',
  conductivity: 'Conductivity',
  thermal: 'Thermal',
  corrosion: 'Corrosion',
  hardness: 'Hardness',
};

export const RESOURCE_CLASSES = ['ore', 'crystal', 'liquid', 'gas', 'biomass'] as const;
export type ResourceClass = (typeof RESOURCE_CLASSES)[number];

export const CLASS_LABELS: Record<ResourceClass, string> = {
  ore: 'Ore',
  crystal: 'Crystal',
  liquid: 'Liquid',
  gas: 'Gas',
  biomass: 'Biomass',
};

export interface ClassProfile {
  label: string;
  description: string;
  weight: number;
  statMeans: Record<StatKey, number>;
  primary: readonly StatKey[];
  sigma: number;
}

export const CLASS_PROFILES: Record<ResourceClass, ClassProfile> = {
  ore: {
    label: 'Ore',
    description: 'Dense metallic stock for structural and mechanical parts.',
    weight: 26,
    statMeans: { purity: 520, density: 690, bond: 580, conductivity: 360, thermal: 430, corrosion: 470, hardness: 720 },
    primary: ['hardness', 'density'],
    sigma: 115,
  },
  crystal: {
    label: 'Crystal',
    description: 'High-purity lattice material for optics, sensors, and circuits.',
    weight: 18,
    statMeans: { purity: 650, density: 520, bond: 420, conductivity: 640, thermal: 500, corrosion: 380, hardness: 610 },
    primary: ['purity', 'conductivity'],
    sigma: 125,
  },
  liquid: {
    label: 'Liquid',
    description: 'Reactive solvents, coolants, and catalysts pumped from the water table.',
    weight: 18,
    statMeans: { purity: 560, density: 470, bond: 300, conductivity: 520, thermal: 580, corrosion: 610, hardness: 210 },
    primary: ['corrosion', 'purity'],
    sigma: 120,
  },
  gas: {
    label: 'Gas',
    description: 'Volatile atmospheric fractions for thermal and pressure systems.',
    weight: 16,
    statMeans: { purity: 600, density: 180, bond: 220, conductivity: 430, thermal: 640, corrosion: 520, hardness: 120 },
    primary: ['thermal', 'purity'],
    sigma: 130,
  },
  biomass: {
    label: 'Biomass',
    description: 'Organic stock for binders, filters, and composite fibers.',
    weight: 22,
    statMeans: { purity: 540, density: 420, bond: 660, conductivity: 280, thermal: 360, corrosion: 600, hardness: 380 },
    primary: ['bond', 'corrosion'],
    sigma: 110,
  },
};

export const STAT_FLOOR = 40;
export const STAT_CEIL = 1000;

export type QualityTier = 1 | 2 | 3 | 4 | 5;

export interface ZoneDef {
  id: string;
  name: string;
  kind: string;
  lat: number;
  lon: number;
  radiusKm: number;
  classBias: Record<ResourceClass, number>;
}

/** Launch district: Seattle, Washington. Six real districts. */
export const ZONES: readonly ZoneDef[] = [
  {
    id: 'downtown-core',
    name: 'Downtown & Pike Place',
    kind: 'commercial',
    lat: 47.6097,
    lon: -122.3373,
    radiusKm: 1.2,
    classBias: { ore: 0.8, crystal: 1.25, liquid: 0.9, gas: 0.85, biomass: 0.9 },
  },
  {
    id: 'south-lake-union',
    name: 'South Lake Union',
    kind: 'tech-campus',
    lat: 47.6235,
    lon: -122.3365,
    radiusKm: 1.3,
    classBias: { ore: 0.7, crystal: 1.3, liquid: 0.85, gas: 1.0, biomass: 1.15 },
  },
  {
    id: 'university-district',
    name: 'University District',
    kind: 'institutional',
    lat: 47.659,
    lon: -122.3132,
    radiusKm: 1.2,
    classBias: { ore: 0.7, crystal: 1.25, liquid: 0.8, gas: 1.0, biomass: 1.2 },
  },
  {
    id: 'elliot-bay',
    name: 'Elliott Bay Waterfront',
    kind: 'waterfront',
    lat: 47.612,
    lon: -122.343,
    radiusKm: 1.7,
    classBias: { ore: 0.75, crystal: 0.9, liquid: 1.6, gas: 1.15, biomass: 1.05 },
  },
  {
    id: 'georgetown-sodo',
    name: 'Georgetown & SODO',
    kind: 'industrial',
    lat: 47.552,
    lon: -122.333,
    radiusKm: 1.9,
    classBias: { ore: 1.55, crystal: 1.1, liquid: 1.1, gas: 0.95, biomass: 0.7 },
  },
  {
    id: 'fremont-ballard',
    name: 'Fremont & Ballard',
    kind: 'residential',
    lat: 47.65,
    lon: -122.35,
    radiusKm: 1.6,
    classBias: { ore: 1.0, crystal: 0.85, liquid: 0.85, gas: 1.1, biomass: 1.2 },
  },
] as const;

export const CITY = {
  name: 'Seattle',
  region: 'Washington',
  country: 'United States',
  lat: 47.6097,
  lon: -122.3331,
  gridSize: 64,
} as const;

export interface SpawnPlanet {
  zoneId: string;
  zoneName: string;
  zoneKind: string;
  lat: number;
  lon: number;
  peakX: number;
  peakY: number;
  peakConc: number;
  noiseSeed: string;
}

export interface Spawn {
  id: string;
  epochDay: string;
  class: ResourceClass;
  name: string;
  stats: Record<StatKey, number>;
  qualityTier: QualityTier;
  composite: number;
  lifespanDays: number;
  bornAt: string;
  expiresAt: string;
  poolUnits: number;
  extractedUnits: number;
  planets: SpawnPlanet[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function getZone(id: string): ZoneDef | undefined {
  return ZONES.find((zone) => zone.id === id);
}

export function compositeScore(resourceClass: ResourceClass, stats: Record<StatKey, number>): number {
  const primary = CLASS_PROFILES[resourceClass].primary;
  let total = 0;
  for (const key of primary) total += stats[key];
  return Math.round(total / primary.length);
}

export function qualityTier(composite: number): QualityTier {
  if (composite >= 760) return 5;
  if (composite >= 680) return 4;
  if (composite >= 600) return 3;
  if (composite >= 520) return 2;
  return 1;
}

export function isValidEpochDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const parsed = new Date(`${day}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

export function currentEpochDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Next daily wave: 00:05 UTC. */
export function nextWaveAt(now: Date = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 5, 0, 0));
  return next.toISOString();
}

/**
 * Generate the full wave for a UTC day. Pure function of (worldSeed, epochDay).
 */
export function generateWave(epochDay: string, worldSeed: string = WORLD_SEED): Spawn[] {
  if (!isValidEpochDay(epochDay)) throw new Error(`Invalid epoch day: ${epochDay}`);
  const rng = makeRng(`${worldSeed}:${epochDay}`);
  const count = rng.int(38, 52);
  const usedNames = new Set<string>();
  const spawns: Spawn[] = [];
  const bornMs = Date.parse(`${epochDay}T00:00:00.000Z`);
  const compactDay = epochDay.replaceAll('-', '');

  for (let i = 0; i < count; i++) {
    const resourceClass = rng.weighted(
      RESOURCE_CLASSES.map((cls) => [cls, CLASS_PROFILES[cls].weight] as const),
    );
    const profile = CLASS_PROFILES[resourceClass];

    let name = generateResourceName(rng, resourceClass);
    for (let attempt = 0; attempt < 8 && usedNames.has(name); attempt++) {
      name = generateResourceName(rng, resourceClass);
    }
    if (usedNames.has(name)) name = `${name} ${i + 1}`;
    usedNames.add(name);

    const stats = {} as Record<StatKey, number>;
    for (const key of STAT_KEYS) {
      stats[key] = clamp(
        Math.round(profile.statMeans[key] + rng.gauss() * profile.sigma),
        STAT_FLOOR,
        STAT_CEIL,
      );
    }

    // Anti-correlation: high purity always costs the class's signature non-purity stat.
    if (stats.purity > 650) {
      const antiKey: StatKey = profile.primary.find((key) => key !== 'purity') ?? 'purity';
      stats[antiKey] = clamp(
        Math.round(stats[antiKey] - (stats.purity - 650) * 0.35),
        STAT_FLOOR,
        STAT_CEIL,
      );
    }

    const composite = compositeScore(resourceClass, stats);
    const tier = qualityTier(composite);
    const lifespanDays = clamp(21 - tier * 2 + rng.int(-2, 2), 3, 24);
    const poolUnits = Math.round((500 + tier * 450 + rng.int(0, 600)) * (1 + lifespanDays / 20));

    const id = `LTH-${compactDay}-${String(i + 1).padStart(3, '0')}`;

    // Pick 1–3 distinct zones weighted by class affinity.
    const zoneCount = rng.int(1, 3);
    const remaining = ZONES.map((zone) => [zone, zone.classBias[resourceClass]] as const);
    const planets: SpawnPlanet[] = [];
    for (let z = 0; z < zoneCount && remaining.length > 0; z++) {
      const picked = rng.weighted(remaining);
      const idx = remaining.findIndex(([zone]) => zone.id === picked.id);
      if (idx >= 0) remaining.splice(idx, 1);
      const peakConc = clamp(Math.round(rng.range(520, 720) * picked.classBias[resourceClass]), 320, 980);
      planets.push({
        zoneId: picked.id,
        zoneName: picked.name,
        zoneKind: picked.kind,
        lat: picked.lat,
        lon: picked.lon,
        peakX: rng.int(0, CITY.gridSize - 1),
        peakY: rng.int(0, CITY.gridSize - 1),
        peakConc,
        noiseSeed: `${worldSeed}:${epochDay}:${id}:${picked.id}:noise`,
      });
    }

    spawns.push({
      id,
      epochDay,
      class: resourceClass,
      name,
      stats,
      qualityTier: tier,
      composite,
      lifespanDays,
      bornAt: new Date(bornMs).toISOString(),
      expiresAt: new Date(bornMs + lifespanDays * 86_400_000).toISOString(),
      poolUnits,
      extractedUnits: 0,
      planets,
    });
  }

  return spawns;
}

/** Deterministic radial concentration field for a spawn-zone pair, 0–1000. */
export function concentrationAt(
  planet: Pick<SpawnPlanet, 'peakX' | 'peakY' | 'peakConc'>,
  x: number,
  y: number,
  gridSize: number = CITY.gridSize,
): number {
  const dx = (x - planet.peakX) / (gridSize * 0.42);
  const dy = (y - planet.peakY) / (gridSize * 0.42);
  const distance = Math.sqrt(dx * dx + dy * dy);
  const falloff = Math.max(0, 1 - distance);
  return Math.round(planet.peakConc * falloff * falloff * (3 - 2 * falloff));
}

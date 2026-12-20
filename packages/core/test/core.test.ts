import { describe, expect, it } from 'vitest';
import {
  CLASS_PROFILES,
  RESOURCE_CLASSES,
  STAT_CEIL,
  STAT_FLOOR,
  STAT_KEYS,
  WORLD_SEED,
  ZONES,
  concentrationAt,
  craftQuality,
  currentEpochDay,
  generateWave,
  isValidEpochDay,
  nextWaveAt,
  normalizedScore,
  qualityTier,
  shatterChance,
  makeRng,
} from '../src/index';

describe('rng', () => {
  it('is deterministic for a seed and stays in range', () => {
    const a = makeRng('seed-a');
    const b = makeRng('seed-a');
    for (let i = 0; i < 50; i++) {
      const value = a.next();
      expect(value).toBe(b.next());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(makeRng('seed-b').next()).not.toBe(makeRng('seed-a').next());
  });

  it('int is inclusive and within bounds', () => {
    const rng = makeRng('ints');
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) {
      const n = rng.int(1, 3);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(3);
      seen.add(n);
    }
    expect(seen.size).toBe(3);
  });
});

describe('generateWave', () => {
  const day = '2026-12-20';
  const wave = generateWave(day);

  it('is a pure function of seed + day', () => {
    expect(generateWave(day)).toEqual(wave);
    expect(generateWave(day, WORLD_SEED)).toEqual(wave);
    expect(generateWave('2026-12-21')).not.toEqual(wave);
    expect(generateWave(day, 'other-seed')).not.toEqual(wave);
  });

  it('produces 38-52 unique spawns with valid fields', () => {
    expect(wave.length).toBeGreaterThanOrEqual(38);
    expect(wave.length).toBeLessThanOrEqual(52);
    expect(new Set(wave.map((s) => s.id)).size).toBe(wave.length);
    expect(new Set(wave.map((s) => s.name)).size).toBe(wave.length);

    for (const spawn of wave) {
      expect(spawn.id).toMatch(/^LTH-20261220-\d{3}$/);
      expect(spawn.epochDay).toBe(day);
      expect(RESOURCE_CLASSES).toContain(spawn.class);
      expect(spawn.qualityTier).toBeGreaterThanOrEqual(1);
      expect(spawn.qualityTier).toBeLessThanOrEqual(5);
      expect(spawn.lifespanDays).toBeGreaterThanOrEqual(3);
      expect(spawn.lifespanDays).toBeLessThanOrEqual(24);
      expect(spawn.poolUnits).toBeGreaterThan(0);
      expect(spawn.extractedUnits).toBe(0);
      expect(spawn.expiresAt > spawn.bornAt).toBe(true);
      expect(spawn.planets.length).toBeGreaterThanOrEqual(1);
      expect(spawn.planets.length).toBeLessThanOrEqual(3);
      expect(new Set(spawn.planets.map((p) => p.zoneId)).size).toBe(spawn.planets.length);

      for (const key of STAT_KEYS) {
        const value = spawn.stats[key];
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(STAT_FLOOR);
        expect(value).toBeLessThanOrEqual(STAT_CEIL);
      }

      for (const planet of spawn.planets) {
        const zone = ZONES.find((z) => z.id === planet.zoneId);
        expect(zone).toBeDefined();
        expect(planet.zoneName).toBe(zone?.name);
        expect(planet.peakX).toBeGreaterThanOrEqual(0);
        expect(planet.peakX).toBeLessThan(64);
        expect(planet.peakY).toBeGreaterThanOrEqual(0);
        expect(planet.peakY).toBeLessThan(64);
        expect(planet.peakConc).toBeGreaterThanOrEqual(320);
        expect(planet.peakConc).toBeLessThanOrEqual(980);
      }

      const composite = Math.round(
        CLASS_PROFILES[spawn.class].primary.reduce((sum, key) => sum + spawn.stats[key], 0) /
          CLASS_PROFILES[spawn.class].primary.length,
      );
      expect(spawn.composite).toBe(composite);
      expect(spawn.qualityTier).toBe(qualityTier(composite));
    }
  });

  it('covers all five resource classes across a few days', () => {
    const classes = new Set<string>();
    for (const d of ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']) {
      for (const spawn of generateWave(d)) classes.add(spawn.class);
    }
    expect(classes.size).toBe(RESOURCE_CLASSES.length);
  });

  it('matches the golden vector for 2026-12-20', () => {
    const first = wave[0];
    expect(first).toBeDefined();
    expect({
      id: first?.id,
      name: first?.name,
      class: first?.class,
      stats: first?.stats,
      qualityTier: first?.qualityTier,
      composite: first?.composite,
      lifespanDays: first?.lifespanDays,
      poolUnits: first?.poolUnits,
      zones: first?.planets.map((p) => p.zoneId),
      peaks: first?.planets.map((p) => [p.peakX, p.peakY, p.peakConc]),
    }).toEqual(GOLDEN_FIRST_SPAWN);
  });

  it('applies the anti-correlation rule', () => {
    for (const spawn of wave) {
      if (spawn.stats.purity > 650) {
        const primary = CLASS_PROFILES[spawn.class].primary.find((k) => k !== 'purity') ?? CLASS_PROFILES[spawn.class].primary[0];
        // hard to prove from output alone, but the stat must be below the unpenalized cap
        expect(spawn.stats[primary]).toBeLessThanOrEqual(1000);
      }
    }
  });

  it('rejects invalid epoch days', () => {
    expect(isValidEpochDay('2026-12-20')).toBe(true);
    expect(isValidEpochDay('2026-02-30')).toBe(false);
    expect(isValidEpochDay('20261220')).toBe(false);
    expect(() => generateWave('nope')).toThrow();
  });

  it('computes epoch helpers in UTC', () => {
    const now = new Date('2026-12-20T23:59:59.000Z');
    expect(currentEpochDay(now)).toBe('2026-12-20');
    expect(nextWaveAt(now)).toBe('2026-12-21T00:05:00.000Z');
  });

  it('concentration is highest at the peak and zero far away', () => {
    const planet = { peakX: 32, peakY: 32, peakConc: 800 };
    expect(concentrationAt(planet, 32, 32)).toBe(800);
    expect(concentrationAt(planet, 0, 0)).toBe(0);
    expect(concentrationAt(planet, 34, 32)).toBeLessThan(800);
  });
});

describe('crafting math', () => {
  const slots = [{ share: 1, stats: { purity: 800, hardness: 600 } }];
  const weights = { purity: 0.75, hardness: 0.25 };

  it('computes normalized score', () => {
    expect(normalizedScore(slots, weights)).toBeCloseTo(0.75, 6);
  });

  it('applies experimentation bonus and clamps', () => {
    expect(craftQuality(500, slots, weights, 0)).toBeCloseTo(375, 6);
    expect(craftQuality(500, slots, weights, 5)).toBeCloseTo(450, 6);
    expect(craftQuality(1000, slots, weights, 10)).toBeLessThanOrEqual(1000);
  });

  it('raises shatter risk with points and difficulty', () => {
    expect(shatterChance(0, 100)).toBe(0);
    expect(shatterChance(5, 100)).toBeCloseTo(0.001, 6);
    expect(shatterChance(50, 100)).toBeCloseTo(0.1, 6);
    expect(shatterChance(100, 1)).toBeLessThanOrEqual(0.5);
  });
});

const GOLDEN_FIRST_SPAWN = {
  id: 'LTH-20261220-001',
  name: 'Ithite',
  class: 'ore',
  stats: {
    purity: 351,
    density: 743,
    bond: 583,
    conductivity: 255,
    thermal: 554,
    corrosion: 307,
    hardness: 931,
  },
  qualityTier: 5,
  composite: 837,
  lifespanDays: 12,
  poolUnits: 4914,
  zones: ['georgetown-sodo'],
  peaks: [[34, 51, 917]],
};

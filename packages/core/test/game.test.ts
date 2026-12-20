import { describe, expect, it } from 'vitest';
import {
  ENERGY_MAX,
  ENERGY_REGEN_MS,
  harvestYield,
  planCraftConsumption,
  regenEnergy,
  starterGrants,
} from '../src/game';

describe('energy', () => {
  it('regenerates over time and caps at max', () => {
    const start = 1_000_000;
    const state = { energy: 50, max: ENERGY_MAX, lastTickMs: start };
    expect(regenEnergy(start + ENERGY_REGEN_MS * 3, state).energy).toBe(53);
    expect(regenEnergy(start + ENERGY_REGEN_MS * 3, state).lastTickMs).toBe(start + ENERGY_REGEN_MS * 3);
    const full = { energy: 99, max: ENERGY_MAX, lastTickMs: start };
    expect(regenEnergy(start + ENERGY_REGEN_MS * 100, full).energy).toBe(ENERGY_MAX);
  });

  it('does not regenerate in the past', () => {
    const state = { energy: 50, max: ENERGY_MAX, lastTickMs: 5000 };
    expect(regenEnergy(1000, state)).toEqual({ energy: 50, max: ENERGY_MAX, lastTickMs: 5000 });
  });
});

describe('harvestYield', () => {
  it('scales with concentration and tool quality, stays in 1-60', () => {
    expect(harvestYield(0, 0)).toBeGreaterThanOrEqual(1);
    expect(harvestYield(1000, 1)).toBeLessThanOrEqual(60);
    expect(harvestYield(900, 0.8)).toBeGreaterThan(harvestYield(200, 0.25));
  });
});

describe('planCraftConsumption', () => {
  it('rejects empty slots', () => {
    expect(planCraftConsumption([])).toMatchObject({ code: 'no_slots' });
  });

  it('computes per-lot amounts from shares', () => {
    const result = planCraftConsumption([
      { share: 0.6, lotId: 1, lotUnits: 100 },
      { share: 0.4, lotId: 2, lotUnits: 50 },
    ]);
    expect(Array.isArray(result)).toBe(true);
    expect(result).toEqual([
      { lotId: 1, amount: 60 },
      { lotId: 2, amount: 20 },
    ]);
  });

  it('rejects when a lot lacks units', () => {
    const result = planCraftConsumption([
      { share: 0.5, lotId: 1, lotUnits: 0 },
      { share: 0.5, lotId: 2, lotUnits: 50 },
    ]);
    expect(result).toMatchObject({ code: 'insufficient_units' });
  });

  it('rejects duplicate lots', () => {
    const result = planCraftConsumption([
      { share: 0.5, lotId: 1, lotUnits: 100 },
      { share: 0.5, lotId: 1, lotUnits: 100 },
    ]);
    expect(result).toMatchObject({ code: 'duplicate_lot' });
  });
});

describe('starterGrants', () => {
  it('gives a scanner and a harvester', () => {
    const grants = starterGrants();
    expect(grants.map((g) => g.schematicId).sort()).toEqual(['field-scanner', 'hand-harvester']);
  });
});

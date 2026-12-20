/**
 * Pure Phase-2 game math: energy, harvesting, crafting consumption.
 * No I/O, no Date.now() inside — callers pass timestamps.
 */

export const ENERGY_MAX = 100;
export const ENERGY_REGEN_MS = 120_000; // +1 per 2 minutes
export const STARTER_CREDITS = 250;

export const SURVEY_ENERGY = 5;
export const SURVEY_CHARGE = 1;
export const HARVEST_ENERGY = 10;
export const HARVEST_CHARGE = 1;
export const CRAFT_ENERGY = 8;
export const SCAN_TTL_MS = 86_400_000; // 24 h

export interface EnergyState {
  energy: number;
  max: number;
  lastTickMs: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Regenerates energy lazily from (now, lastTick, energy). Never exceeds max. */
export function regenEnergy(nowMs: number, state: EnergyState): EnergyState {
  const max = state.max > 0 ? state.max : ENERGY_MAX;
  const elapsed = Math.max(0, nowMs - state.lastTickMs);
  const gained = Math.floor(elapsed / ENERGY_REGEN_MS);
  const energy = Math.min(max, state.energy + gained);
  const lastTickMs = gained > 0 ? state.lastTickMs + gained * ENERGY_REGEN_MS : state.lastTickMs;
  return { energy, max, lastTickMs };
}

/** Harvest yield in units from a spawn concentration (0-1000) and tool quality (0-1). */
export function harvestYield(concentration: number, toolQuality: number): number {
  const conc = clamp(concentration, 0, 1000);
  const quality = clamp(toolQuality, 0, 1);
  return clamp(Math.round(6 + conc * 0.05 * (0.6 + quality)), 1, 60);
}

export interface CraftSlotInput {
  share: number;
  lotId: number;
  lotUnits: number;
}

export interface CraftConsumption {
  lotId: number;
  amount: number;
}

export interface CraftValidationError {
  code: string;
  message: string;
}

/**
 * Validates that slots reference distinct lots with enough units for their share,
 * and returns the deterministic per-lot consumption.
 */
export function planCraftConsumption(slots: readonly CraftSlotInput[]): CraftConsumption[] | CraftValidationError {
  if (slots.length === 0) return { code: 'no_slots', message: 'At least one material slot is required.' };
  const seen = new Set<number>();
  for (const slot of slots) {
    if (!(slot.share > 0)) return { code: 'bad_share', message: 'Every slot needs a positive share.' };
    if (seen.has(slot.lotId)) {
      return { code: 'duplicate_lot', message: 'Each lot can only be used once per craft.' };
    }
    seen.add(slot.lotId);
  }
  const consumption: CraftConsumption[] = [];
  for (const slot of slots) {
    const amount = Math.max(1, Math.floor(slot.lotUnits * slot.share));
    if (amount > slot.lotUnits) {
      return {
        code: 'insufficient_units',
        message: `Lot ${slot.lotId} needs ${amount} units but only has ${slot.lotUnits}.`,
      };
    }
    consumption.push({ lotId: slot.lotId, amount });
  }
  return consumption;
}

export interface StarterGrant {
  schematicId: string;
  name: string;
  kind: string;
  quality: number;
  conditionMax: number;
}

/** Bootstrap kits every new player receives — deliberately weak, limited charges. */
export function starterGrants(): StarterGrant[] {
  return [
    {
      schematicId: 'field-scanner',
      name: 'Field Scanner',
      kind: 'tool',
      quality: 0.25,
      conditionMax: 20,
    },
    {
      schematicId: 'hand-harvester',
      name: 'Hand Harvester',
      kind: 'tool',
      quality: 0.25,
      conditionMax: 30,
    },
  ];
}

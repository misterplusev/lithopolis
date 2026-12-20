import type { StatKey } from './resources';

export interface CraftSlot {
  share: number;
  stats: Partial<Record<StatKey, number>>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * normalized = Σ_slots share_s × Σ_stat w[slot,stat] × (stat / 1000)
 * Stat weights may be unnormalized; they are normalized by their sum.
 */
export function normalizedScore(
  slots: readonly CraftSlot[],
  statWeights: Partial<Record<StatKey, number>>,
): number {
  const weightEntries = Object.entries(statWeights).filter(([, w]) => (w ?? 0) > 0) as [StatKey, number][];
  const weightTotal = weightEntries.reduce((sum, [, w]) => sum + w, 0);
  if (weightTotal <= 0) return 0;

  const shareTotal = slots.reduce((sum, slot) => sum + slot.share, 0) || 1;
  let total = 0;
  for (const slot of slots) {
    let slotScore = 0;
    for (const [key, weight] of weightEntries) {
      const value = clamp(slot.stats[key] ?? 0, 0, 1000);
      slotScore += (weight / weightTotal) * (value / 1000);
    }
    total += (slot.share / shareTotal) * slotScore;
  }
  return clamp(total, 0, 1);
}

/**
 * quality = clamp(base × normalized × (1 + experimentPoints × 0.04), 0, 1000)
 */
export function craftQuality(
  base: number,
  slots: readonly CraftSlot[],
  statWeights: Partial<Record<StatKey, number>>,
  experimentPoints: number,
): number {
  const normalized = normalizedScore(slots, statWeights);
  const experiment = 1 + Math.max(0, experimentPoints) * 0.04;
  return clamp(base * normalized * experiment, 0, 1000);
}

/**
 * Experimentation risk: shatter = clamp(points² / (difficulty × 250), 0, 0.5)
 */
export function shatterChance(experimentPoints: number, difficulty: number): number {
  const points = Math.max(0, experimentPoints);
  const safeDifficulty = Math.max(1, difficulty);
  return clamp((points * points) / (safeDifficulty * 250), 0, 0.5);
}

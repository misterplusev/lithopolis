# 0003 — Resource Simulation

## Seed and determinism

```
waveSeed = "lithopolis-genesis-v1:" + epochDay        (epochDay = YYYY-MM-DD, UTC)
rng      = xoshiro128** seeded by cyrb128(waveSeed)
```

A wave is a pure function of `(WORLD_SEED, epochDay)`. Re-running the generator for any past day reproduces the same spawns, stats, and zones byte-for-byte.

## Wave

- Generated at 00:05 UTC (cron) or lazily on first API call for the day.
- 38–52 spawns per day, drawn from weighted classes:
  **ore 26 · crystal 18 · liquid 18 · gas 16 · biomass 22**.
- Spawn ID: `LTH-YYYYMMDD-NNN` (001-based, deterministic order).

## Stats (0–1000, floor 40)

Purity, Density, Bond, Conductivity, Thermal, Corrosion, Hardness.

Each class defines per-stat means and a shared sigma (≈ 120). A per-stat normal sample comes from the sum of three uniforms (standardized).

**Anti-correlation rule:** if Purity is high, the class's primary stat is reduced:
`primary -= (purity - 650) * 0.35` (clamped when purity > 650). This keeps trade-offs real: a 900-Purity ore is never also the hardest ore.

**Quality tier (1–5):** weighted average of the class's primary stats:

| Tier | Composite |
|---|---|
| 1 | < 520 |
| 2 | 520–599 |
| 3 | 600–679 |
| 4 | 680–759 |
| 5 | ≥ 760 |

## Lifespan and pool

- `lifespanDays = clamp(21 - tier*2 + rng.int(-2, 2), 3, 24)`
- `poolUnits = round((500 + tier*450 + rng.int(0, 600)) * (1 + lifespanDays/20))`
- Active while `expires_at > now` and `extracted_units < pool_units`.
- Depleted or expired spawns never return.

## Planet assignment

Each spawn is placed on 1–3 distinct Tempe zones chosen by weighted sampling using `zone.classBias[class]`. Per zone:

- `peakX`, `peakY` in a 64×64 sector grid (0–63)
- `peakConc` 380–980, scaled by zone affinity
- `noiseSeed = waveSeed + ":" + spawnId + ":" + zoneId + ":noise"`

Concentration at `(x, y)` is a deterministic radial field around the peak (extended with value noise in Phase 2).

## Classes and zone affinity

| Class | Primary stats | Zone bias |
|---|---|---|
| ore | hardness, density | industrial-east ×1.55, papago-park ×1.30 |
| crystal | purity, conductivity | asu-campus ×1.30, mill-ave ×1.25 |
| liquid | corrosion, purity | town-lake ×1.60 |
| gas | thermal, purity | north-tempe ×1.10, town-lake ×1.10 |
| biomass | bond, corrosion | papago-park ×1.30, north-tempe ×1.20 |

## Crafting (core math, Phase 2 wiring)

```
normalized = Σ_slots share_s × Σ_stat w[slot,stat] × (lot_stat / 1000)
quality    = clamp(base × normalized × (1 + experimentPoints × 0.04), 0, 1000)
shatter    = clamp((experimentPoints² / (difficulty × 250)) , 0, 0.5)
```

Every crafted item stores the lots used, their stat snapshot, the crafter, and the exact quality (continuous, not tiers).

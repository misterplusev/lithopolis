# 0005 — Phase 3: Turf, Vending, Jobs

## Turf claims (hex real estate)

- Each district is a flat-top hex grid (axial `q,r`), cell size 120 m, playable radius 9 cells from the district center (`packages/core/src/hex.ts`).
- A player places a **Harvester** on a free cell: costs 50◈ stake + 5 energy + 1 harvester charge. Claim lasts 24 h.
- **Upkeep:** 15◈/day charged by cron. If the wallet can't pay, the claim decays.
- **Income:** active claims pay passive credits from the district's live average spawn concentration (collectible on demand).
- **Harvest bonus:** +10% harvest yield per active claim in the district, capped at +50%.
- Turf is visible to everyone on the canvas (own turf copper, rivals teal, open ground faint). One claim per cell per district (unique index).

## Vending / market

- `listings` table: sellers list lots or items at a price; buyers purchase; 5% tax is burned as a sink.
- Direct ownership transfer on sale; every trade writes to the immutable `ledger`.
- Endpoints: `GET /api/v1/market/listings`, `POST /api/v1/market/list`, `POST /api/v1/market/unlist`, `POST /api/v1/market/buy`.

## Job board (mafia-flavored contracts)

- Daily deterministic job generation per district (`makeRng("lithopolis-jobs:<day>:<zone>:<i>")`), 3–4 jobs each, expire next 00:05 UTC.
- Types: **deliver** (bring N units of a class), **craft** (have a schematic's item ready), **racket** (move units through the neighborhood, tip included).
- Flow: `GET /api/v1/jobs` → `POST /api/v1/jobs/accept` → `POST /api/v1/jobs/complete` (validates inventory, consumes units, pays reward, writes ledger).
- Cron expires stale jobs and processes claim upkeep/decay.

## Ledger

Every credit movement (stake, upkeep, income, market buy/sell/tax, job reward) is appended to `ledger` with timestamp, kind, actor, counterparty, credits, and ref. This is the audit trail for anti-RMT and the future "Economy Report."

## Client

New tabs in the playable slice: **Market** (board + sell form), **Jobs** (board + your contracts), **Turf** (hex canvas, claim mode, collect). Hex math is shared from `@lithopolis/core` so server and client agree on geometry.

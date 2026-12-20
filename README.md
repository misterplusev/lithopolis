# LITHOPOLIS

**The city is the mine.**

LITHOPOLIS is a browser-native, open-world economy MMO built on real geography. Every resource spawn is unique, finite, and temporary. Every tool, vehicle, and weapon is made by a player. No installs, no launchers — just a tab.

- **Launch district:** Seattle, Washington (Downtown & Pike Place, South Lake Union, University District, Elliott Bay Waterfront, Georgetown & SODO, Fremont & Ballard)
- **Stack:** Cloudflare Workers + D1 + static assets, TypeScript monorepo, GitHub Actions
- **Status:** Phase 2 — playable slice live: accounts, real Seattle OSM geo-tiles, survey → harvest → craft loop, inventory + provenance, procedural hero art and ambient audio

## Live

**https://lithopolis.abetscrape.workers.dev** — landing page, live resource tracker, waitlist, public API.

- API:
  - `GET /api/v1/health`
  - `GET /api/v1/world/epoch`
  - `GET /api/v1/world/summary`
  - `GET /api/v1/resources?class=ore&min_purity=600&zone=mill-ave&limit=50`
  - `GET /api/v1/resources/:id`
  - `GET /api/v1/waves/:day`
  - `POST /api/v1/waitlist` `{ "handle": "name", "contact": "optional" }`

## Playable slice (Phase 2)

- **Accounts:** username + password (PBKDF2, 100k iterations), HttpOnly session cookies, no email.
- **Real geo:** six Seattle districts built from OpenStreetMap via Overpass, projected to local meters, simplified, stored in D1, served at `/api/v1/geo/:zone` and drawn on canvas.
- **Loop:** survey a district (reveals live spawns + hotspots for 24 h) → hand-harvest into lots with full stat provenance → craft tools/items with experimentation and shatter risk → inventory.
- **Starter kit:** 250 credits, full energy, Field Scanner + Hand Harvester (limited charges).
- **Assets:** hero key art is a hand-authored SVG (`apps/web/public/art/hero.svg`); ambient audio is generated in-browser with WebAudio (no audio files). No AI-image credits were available, so all art is procedural/vector.

## How it works

1. **Daily waves.** Every 24h UTC a deterministic generator (`packages/core`) creates 38–52 new resource spawns from `worldSeed + epochDay`. Anyone can replay and verify a wave.
2. **Unique stats.** Each spawn gets a 0–1000 vector across Purity, Density, Bond, Conductivity, Thermal, Corrosion, Hardness — with class profiles and an anti-correlation rule so there is never one "best" resource.
3. **Finite and temporary.** Lifespans are 3–24 days and pools are finite. Once a spawn is depleted or expired, it is gone forever.
4. **Real geography.** Spawns attach to Seattle districts weighted by class affinity. The geo-tile pipeline (Overture Maps + OpenStreetMap) will turn these districts into the driveable browser world.
5. **Player-made everything.** Survey tools, harvesters, forges, vehicle mods, weapons — crafted by players from specific resource lots with provenance, then sold in a player market.

## Visual direction

Stylized modern city on real street geometry (Overture/OSM) rendered with WebGPU; C++ game core (Jolt Physics) compiled native for the authoritative server and to WASM for the browser client. See `docs/`.

## Repo layout

```
packages/core     deterministic resource sim, RNG, names, crafting math
apps/worker       Cloudflare Worker API + D1 + cron wave generation
apps/web          landing page, live resource tracker, waitlist (Vite)
docs/             vision, architecture, resource sim spec
```

## Development (cloud-first)

CI runs on every push/PR (`npm test`, `npm run typecheck`, `npm run build:web`). Pushes to `main` apply D1 migrations and deploy the Worker.

```bash
npm ci
npm test
npm run typecheck
npm run build
```

## Legal

Original IP. No Star Wars / SWG names, assets, or audio. Map data attribution when geo tiles ship: © Overture Maps Foundation contributors (CDLA-Permissive 2.0) and © OpenStreetMap contributors (ODbL).

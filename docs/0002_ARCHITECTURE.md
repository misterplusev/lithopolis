# 0002 — Architecture

## Current (Phase 1 — deployed)

```
Browser
  │ HTTPS
  ▼
Cloudflare Worker "lithopolis"
  ├── Static assets (apps/web/dist) — landing, tracker, waitlist
  ├── REST API /api/v1/* — resources, world, waitlist
  ├── Cron 00:05 UTC — generates daily resource wave
  └── D1 "lithopolis-db" — waves, spawns, stats, planets, waitlist, events
```

- **Source of truth:** GitHub `misterplusev/lithopolis` (public). CI builds/tests; push to `main` applies D1 migrations and deploys the Worker via Wrangler.
- **Determinism:** resource waves are a pure function of `WORLD_SEED + epochDay`. The API lazily generates a missing wave; the cron is a convenience, not a dependency. Concurrent generation is idempotent (`INSERT OR IGNORE` with deterministic IDs, wave row written last).
- **No local runtime:** no local server, no local data. Dev builds happen in cloud CI. Scratch used only for authoring commits is deleted.

## Next (Phase 2+ — GTA-like layer)

| Layer | Where | Notes |
|---|---|---|
| Meta/economy plane | Cloudflare Workers + DO/D1/R2/KV | accounts, market, spawn registry, tiles, API firehose |
| Real-time shard | Native C++ process on the existing Oracle Cloud VM (fallback: HF Docker Space) | 30 Hz tick, WebSocket sessions, server-authoritative physics |
| Client | Cloudflare assets | TypeScript renderer (WebGPU, WebGL2 fallback) + Emscripten WASM game core |
| Shared C++ core | `game_core` repo module | Jolt Physics (MIT) + custom vehicle/character/weapon layers; compiled native (server) and WASM (browser) |
| Geo pipeline | GitHub Actions build job → R2 | Overture Maps (CDLA-Permissive 2.0) + OpenStreetMap (ODbL) + Copernicus DEM → compact tile payloads (footprints, heights, road graph, zoning, seeds) |
| AI / economy sim | CI / free notebooks | PufferLib vectorized C++ economy env for tuning; behavior trees + Recast/Detour navmesh for NPCs; RL/ONNX only where it proves value |

### Free-tier rules

- Workers/DO handle economy actions, not 30 Hz physics.
- Clients send idempotent actions (`survey`, `sample`, `craft`, `list`, `buy`).
- Public API responses are edge-cacheable; per-key quotas.
- Every storage/game-logic dependency sits behind an interface so the real-time layer can move if free tiers change.
- No secret values in code or logs; secrets live in GitHub Actions / Cloudflare bindings.

### Tempe launch zones (initial sim coordinates)

| Zone | Type | Center (lat, lon) |
|---|---|---|
| mill-ave | commercial | 33.4266, -111.9407 |
| asu-campus | institutional | 33.4242, -111.9281 |
| town-lake | waterfront | 33.4340, -111.9430 |
| papago-park | open-terrain | 33.4540, -111.9510 |
| north-tempe | residential | 33.4388, -111.9310 |
| industrial-east | industrial | 33.4210, -111.9180 |

Coordinates are placeholders for the geo pipeline; the tile build replaces them with real district polygons and road/building geometry.

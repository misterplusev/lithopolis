# 0001 — Vision

## One line

A GTA-shaped, browser-native open world where the economy is the game: real city geography, resource spawns that happen once and expire, and every tool, vehicle, and weapon made by players.

## Pillars

1. **Scarcity is real.** Daily waves spawn resources with randomly generated stats and finite pools. Expired or depleted resources never return. A 940-Purity lot from last month is a collector's item and a crafting input nobody can reproduce.
2. **Crafters are the supply chain.** No NPC vendors sell gear. Survey tools, harvesters, forges, vehicle mods, and weapons are player-made. The first tools are weak bootstrap kits; everything better comes from another player.
3. **Information is gameplay.** Spawn data is public (API + tracker + Discord). Knowing what spawned, where in the real city, and when it expires is the edge.
4. **Real ground.** The launch district is Seattle, Washington: Downtown & Pike Place, South Lake Union, University District, Elliott Bay Waterfront, Georgetown & SODO, Fremont & Ballard. Real road/building geometry from Overture Maps/OSM becomes the playable world; district character weights which resources can appear.
5. **A tab, not an install.** Browser client (WebGPU + WASM), playable from anywhere, cloud-only backend.

## Non-negotiables

- Original IP only. Mechanics inspired by classic sandbox MMOs; zero Star Wars/SWG names, assets, sounds, or stat acronyms.
- Server-authoritative economy and physics outcomes. Clients only render.
- Free cloud tiers only, no credit card, nothing hosted locally.
- No fake players. Economy bots live only in test/staging simulation.

## Launch slice (definition of done for beta)

Seattle district rendered from real Overture/OSM geometry with stylized art; on-foot + one vehicle; one weapon class; survey → harvest → craft with experimentation → player market; public resource API + tracker + Discord bot; 32+ concurrent players on a single cloud shard.

# 0004 — Entry-Level Promo & 45-Second Trailer Cut

## Positioning

**"Every ore is unique. Once it's gone, it's gone. Everything you use was made by another player. Play free in your browser."**
Never use Star Wars / SWG names, logos, audio, or footage. Mechanics only.

## Cuts to produce

| Cut | Format | Where |
|---|---|---|
| A. 45 s trailer | 1920×1080, 30 fps, burned captions | Landing hero, YouTube, Reddit, Discord |
| B. 15 s vertical hook | 1080×1920, 30 fps | TikTok, Shorts, Reels, X |
| C. 90 s devlog intro | 1920×1080 | YouTube devlog #1 |

## 45 s storyboard (all real in-game capture, no fake gameplay)

| Time | Shot | On-screen text |
|---|---|---|
| 0–3 s | Black → scanner ping ripple over Seattle district map | "Every ore is unique." |
| 3–8 s | Resource tracker: stat card reveals randomized values; purity 903 Nimite | "Once it's gone, it's gone." |
| 8–15 s | Seattle hotspot map zoom, harvester placement, extraction ticker | "Waves spawn daily. Pools run dry." |
| 15–22 s | Crafting bench (Phase 2 UI): slot selection, experimentation sliders, quality reveal | "Push your experimentation." |
| 22–28 s | Item card with provenance (lots used, crafter name) listed on market | "Sign your name to it." |
| 28–35 s | Market board ticker + resource tracker timelapse + Daily Wave tracker | "No NPC shops. No fixed prices." |
| 35–41 s | Two players trade / commission fulfilled | "Everything is player-made." |
| 41–45 s | Logo over Seattle street horizon, URL | "Play free in your browser." |

## Voiceover (~105 words, ~43 s)

> Every world keeps a secret. Resources don't respawn — they spawn once, with stats nobody's seen before, in places nobody's mapped. Survey the frontier. Stake your claim. Pull it from the ground before it's gone forever. Then bring it to the forge. Choose your stock. Push your experimentation. And sign your name to something no one else can make. Everything you need to survive here — your scanner, your harvester, your weapon — was built by another player. No NPC shops. No fixed market. Just a living economy where today's fortune is tomorrow's legend. Play free, right in your browser.

## 15 s vertical hook

0–2 s scanner ping + "Every ore is unique" · 2–6 s stat card reveal · 6–10 s craft slider → item reveal ·
10–13 s market listing · 13–15 s logo + "Play free in browser."

## Cloud production pipeline

1. Seed a dedicated demo world in preview; scripted Playwright capture in GitHub Actions at 1080p → artifacts to R2.
2. FFmpeg rough cut in CI (timings, burned captions) → polish in CapCut Web / Canva (free), assets stored in cloud.
3. Music: YouTube Audio Library or CC0 (license logged). SFX synthesized or CC0. No SWG audio.
4. VO: operator mic or free TTS; captions always burned in.
5. Final MP4s hosted in R2 (Worker range-stream) + YouTube upload.

## Launch calendar

| When | Action |
|---|---|
| T-21 d | Landing + waitlist + Discord open; devlog #0 |
| T-14 d | 15 s teaser; daily "resource of the day" bot on preview |
| T-7 d | Creator seeding: 20–30 small sandbox/MMO/economy creators; press kit (stills, 45 s trailer, fact sheet) |
| T-0 | Open beta + 45 s trailer + devlog #1; posts to r/MMORPG, r/sandboxMMO, X, TikTok/Shorts, itch.io; Discord launch event |
| T+1–14 d | Weekly devlog, player-made item spotlight, first Economy Report infographic |
| T+15–30 d | Founder cosmetic badge, addon showcase contest, retention iteration |

## KPIs

Landing→waitlist ≥20% · waitlist→beta account ≥40% · D1 ≥25% · D7 ≥10% · ≥30% of week-1 actives list or buy ·
median listing time <24 h · Discord ≥150 members by T+14. No paid ads at launch.

import {
  CITY,
  CLASS_LABELS,
  CLASS_PROFILES,
  RESOURCE_CLASSES,
  STAT_KEYS,
  WORLD_SEED,
  ZONES,
  currentEpochDay,
  generateWave,
  isValidEpochDay,
  nextWaveAt,
  type ResourceClass,
  type Spawn,
  type SpawnPlanet,
  type StatKey,
} from '@lithopolis/core';

import { json, error, clampInt } from './http';
import { handleGameRequest } from './game';
import { handleGeoRequest } from './geo';
import { handlePhase3Request, runPhase3Cron } from './phase3';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SESSION_SECRET?: string;
}

async function ensureWave(env: Env, epochDay: string): Promise<void> {
  const existing = await env.DB.prepare('SELECT epoch_day FROM waves WHERE epoch_day = ?')
    .bind(epochDay)
    .first();
  if (existing) return;

  const spawns = generateWave(epochDay);
  const statements: D1PreparedStatement[] = [];

  for (const spawn of spawns) {
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO spawns
          (id, epoch_day, class, name, quality_tier, composite, lifespan_days, born_at, expires_at, pool_units, extracted_units, state)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        spawn.id,
        spawn.epochDay,
        spawn.class,
        spawn.name,
        spawn.qualityTier,
        spawn.composite,
        spawn.lifespanDays,
        spawn.bornAt,
        spawn.expiresAt,
        spawn.poolUnits,
        spawn.extractedUnits,
        'ACTIVE',
      ),
    );
    for (const key of STAT_KEYS) {
      statements.push(
        env.DB.prepare('INSERT OR IGNORE INTO spawn_stats (spawn_id, stat, value) VALUES (?, ?, ?)').bind(
          spawn.id,
          key,
          spawn.stats[key],
        ),
      );
    }
    for (const planet of spawn.planets) {
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO spawn_planets
            (spawn_id, zone_id, zone_name, zone_kind, lat, lon, peak_x, peak_y, peak_conc, noise_seed)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          spawn.id,
          planet.zoneId,
          planet.zoneName,
          planet.zoneKind,
          planet.lat,
          planet.lon,
          planet.peakX,
          planet.peakY,
          planet.peakConc,
          planet.noiseSeed,
        ),
      );
    }
  }

  // Chunked, idempotent (deterministic IDs + INSERT OR IGNORE). Wave row is written last.
  for (let i = 0; i < statements.length; i += 75) {
    await env.DB.batch(statements.slice(i, i + 75));
  }

  const waveResult = await env.DB.prepare(
    'INSERT OR IGNORE INTO waves (epoch_day, seed, generated_at, spawn_count) VALUES (?, ?, ?, ?)',
  )
    .bind(epochDay, `${WORLD_SEED}:${epochDay}`, new Date().toISOString(), spawns.length)
    .run();

  if (waveResult.meta.changes > 0) {
    await env.DB.prepare('INSERT INTO events (ts, type, payload) VALUES (?, ?, ?)')
      .bind(
        new Date().toISOString(),
        'wave.created',
        JSON.stringify({ epochDay, count: spawns.length, seed: `${WORLD_SEED}:${epochDay}` }),
      )
      .run();
  }
}

interface SpawnRow {
  id: string;
  epoch_day: string;
  class: string;
  name: string;
  quality_tier: number;
  composite: number;
  lifespan_days: number;
  born_at: string;
  expires_at: string;
  pool_units: number;
  extracted_units: number;
  state: string;
}

interface PlanetRow {
  spawn_id: string;
  zone_id: string;
  zone_name: string;
  zone_kind: string;
  lat: number;
  lon: number;
  peak_x: number;
  peak_y: number;
  peak_conc: number;
  noise_seed: string;
}

interface StatRow {
  spawn_id: string;
  stat: string;
  value: number;
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function effectiveState(row: SpawnRow, nowIso: string): 'ACTIVE' | 'DEPLETED' | 'EXPIRED' {
  if (row.extracted_units >= row.pool_units) return 'DEPLETED';
  if (row.expires_at <= nowIso) return 'EXPIRED';
  return 'ACTIVE';
}

function rowToDto(
  row: SpawnRow,
  stats: Record<string, number>,
  planets: SpawnPlanet[],
  nowIso: string,
): Record<string, unknown> {
  const state = effectiveState(row, nowIso);
  return {
    id: row.id,
    epochDay: row.epoch_day,
    class: row.class,
    classLabel: CLASS_LABELS[row.class as ResourceClass] ?? row.class,
    name: row.name,
    qualityTier: row.quality_tier,
    composite: row.composite,
    stats: Object.fromEntries(STAT_KEYS.map((key) => [key, stats[key] ?? 0])),
    lifespanDays: row.lifespan_days,
    bornAt: row.born_at,
    expiresAt: row.expires_at,
    poolUnits: row.pool_units,
    extractedUnits: row.extracted_units,
    remainingUnits: Math.max(0, row.pool_units - row.extracted_units),
    state,
    planets,
  };
}

async function hydrateSpawns(
  env: Env,
  rows: SpawnRow[],
  nowIso: string,
): Promise<Record<string, unknown>[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const statsBySpawn = new Map<string, Record<string, number>>();
  const planetsBySpawn = new Map<string, SpawnPlanet[]>();

  for (const idChunk of chunks(ids, 80)) {
    const statResult = await env.DB.prepare(
      `SELECT spawn_id, stat, value FROM spawn_stats WHERE spawn_id IN (${placeholders(idChunk.length)})`,
    )
      .bind(...idChunk)
      .all<StatRow>();
    for (const statRow of statResult.results) {
      const record = statsBySpawn.get(statRow.spawn_id) ?? {};
      record[statRow.stat] = statRow.value;
      statsBySpawn.set(statRow.spawn_id, record);
    }

    const planetResult = await env.DB.prepare(
      `SELECT * FROM spawn_planets WHERE spawn_id IN (${placeholders(idChunk.length)})`,
    )
      .bind(...idChunk)
      .all<PlanetRow>();
    for (const row of planetResult.results) {
      const list = planetsBySpawn.get(row.spawn_id) ?? [];
      list.push({
        zoneId: row.zone_id,
        zoneName: row.zone_name,
        zoneKind: row.zone_kind,
        lat: row.lat,
        lon: row.lon,
        peakX: row.peak_x,
        peakY: row.peak_y,
        peakConc: row.peak_conc,
        noiseSeed: row.noise_seed,
      });
      planetsBySpawn.set(row.spawn_id, list);
    }
  }

  return rows.map((row) =>
    rowToDto(row, statsBySpawn.get(row.id) ?? {}, planetsBySpawn.get(row.id) ?? [], nowIso),
  );
}

async function handleListResources(url: URL, env: Env): Promise<Response> {
  const now = new Date();
  const nowIso = now.toISOString();
  const today = currentEpochDay(now);
  await ensureWave(env, today);

  const params = url.searchParams;
  const active = params.get('active') !== '0';
  const classFilter = params.get('class');
  const zoneFilter = params.get('zone');
  const tierFilter = params.get('tier');
  const minPurity = params.has('min_purity') ? clampInt(params.get('min_purity'), 0, 0, 1000) : null;
  const limit = clampInt(params.get('limit'), 60, 1, 200);
  const sort = params.get('sort') ?? 'purity';

  const where: string[] = [];
  const binds: unknown[] = [];

  if (active) {
    where.push("s.state = 'ACTIVE' AND s.expires_at > ? AND s.extracted_units < s.pool_units");
    binds.push(nowIso);
  }
  if (classFilter && (RESOURCE_CLASSES as readonly string[]).includes(classFilter)) {
    where.push('s.class = ?');
    binds.push(classFilter);
  }
  if (tierFilter) {
    const tier = clampInt(tierFilter, 0, 1, 5);
    if (tier > 0) {
      where.push('s.quality_tier = ?');
      binds.push(tier);
    }
  }
  if (zoneFilter && ZONES.some((zone) => zone.id === zoneFilter)) {
    where.push('EXISTS (SELECT 1 FROM spawn_planets sp WHERE sp.spawn_id = s.id AND sp.zone_id = ?)');
    binds.push(zoneFilter);
  }
  if (minPurity !== null) {
    where.push(
      "EXISTS (SELECT 1 FROM spawn_stats ss WHERE ss.spawn_id = s.id AND ss.stat = 'purity' AND ss.value >= ?)",
    );
    binds.push(minPurity);
  }

  const orderBy =
    sort === 'purity'
      ? "ORDER BY (SELECT value FROM spawn_stats ss WHERE ss.spawn_id = s.id AND ss.stat = 'purity') DESC, s.id"
      : 'ORDER BY s.born_at DESC, s.id ASC';

  const sql = `SELECT s.* FROM spawns s ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ${orderBy} LIMIT ?`;
  binds.push(limit);

  const result = await env.DB.prepare(sql)
    .bind(...binds)
    .all<SpawnRow>();
  const resources = await hydrateSpawns(env, result.results, nowIso);

  return json({
    ok: true,
    epochDay: today,
    asOf: nowIso,
    count: resources.length,
    resources,
  });
}

async function handleResourceDetail(id: string, env: Env): Promise<Response> {
  const now = new Date();
  const nowIso = now.toISOString();
  const row = await env.DB.prepare('SELECT * FROM spawns WHERE id = ?').bind(id).first<SpawnRow>();
  if (!row) return error(404, 'not_found', `No resource spawn ${id}`);
  const [dto] = await hydrateSpawns(env, [row], nowIso);
  return json({ ok: true, asOf: nowIso, resource: dto });
}

async function handleWave(day: string, env: Env): Promise<Response> {
  if (!isValidEpochDay(day)) return error(400, 'bad_day', 'epoch day must be YYYY-MM-DD');
  await ensureWave(env, day);
  const rows = await env.DB.prepare('SELECT * FROM spawns WHERE epoch_day = ? ORDER BY id ASC')
    .bind(day)
    .all<SpawnRow>();
  const nowIso = new Date().toISOString();
  const resources = await hydrateSpawns(env, rows.results, nowIso);
  return json({
    ok: true,
    epochDay: day,
    seed: `${WORLD_SEED}:${day}`,
    count: resources.length,
    spawns: resources,
  });
}

async function handleEpoch(env: Env): Promise<Response> {
  const now = new Date();
  const nowIso = now.toISOString();
  const today = currentEpochDay(now);
  await ensureWave(env, today);

  const totals = await env.DB.prepare(
    "SELECT COUNT(*) AS active, COALESCE(SUM(pool_units - extracted_units), 0) AS remaining FROM spawns WHERE state = 'ACTIVE' AND expires_at > ? AND extracted_units < pool_units",
  )
    .bind(nowIso)
    .first<{ active: number; remaining: number }>();
  const todayRow = await env.DB.prepare('SELECT spawn_count FROM waves WHERE epoch_day = ?')
    .bind(today)
    .first<{ spawn_count: number }>();

  return json({
    ok: true,
    now: nowIso,
    today,
    worldSeed: WORLD_SEED,
    city: CITY,
    zones: ZONES.length,
    activeSpawns: totals?.active ?? 0,
    remainingUnits: totals?.remaining ?? 0,
    todaySpawnCount: todayRow?.spawn_count ?? 0,
    nextWaveAt: nextWaveAt(now),
  });
}

async function handleSummary(env: Env): Promise<Response> {
  const now = new Date();
  const nowIso = now.toISOString();
  const today = currentEpochDay(now);
  await ensureWave(env, today);

  const [byClassResult, totals, topPurity] = await Promise.all([
    env.DB.prepare(
      "SELECT class, COUNT(*) AS count FROM spawns WHERE state = 'ACTIVE' AND expires_at > ? AND extracted_units < pool_units GROUP BY class ORDER BY count DESC",
    )
      .bind(nowIso)
      .all<{ class: string; count: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS active, COALESCE(SUM(pool_units), 0) AS pool, COALESCE(SUM(extracted_units), 0) AS extracted FROM spawns WHERE state = 'ACTIVE' AND expires_at > ? AND extracted_units < pool_units",
    )
      .bind(nowIso)
      .first<{ active: number; pool: number; extracted: number }>(),
    env.DB.prepare(
      `SELECT s.id, s.name, s.class, s.quality_tier, ss.value AS purity
       FROM spawns s JOIN spawn_stats ss ON ss.spawn_id = s.id AND ss.stat = 'purity'
       WHERE s.state = 'ACTIVE' AND s.expires_at > ? AND s.extracted_units < s.pool_units
       ORDER BY ss.value DESC, s.id LIMIT 1`,
    )
      .bind(nowIso)
      .first<{ id: string; name: string; class: string; quality_tier: number; purity: number }>(),
  ]);

  const byClass: Record<string, number> = {};
  for (const cls of RESOURCE_CLASSES) byClass[cls] = 0;
  for (const row of byClassResult.results) byClass[row.class] = row.count;

  return json({
    ok: true,
    asOf: nowIso,
    activeSpawns: totals?.active ?? 0,
    totalPoolUnits: totals?.pool ?? 0,
    totalExtractedUnits: totals?.extracted ?? 0,
    byClass,
    topPurity: topPurity ?? null,
  });
}

function validateWaitlistHandle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const handle = raw.trim();
  if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(handle)) return null;
  return handle;
}

async function handleWaitlistPost(request: Request, env: Env): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  if (typeof body !== 'object' || body === null) return error(400, 'bad_body', 'Body must be an object');
  const payload = body as Record<string, unknown>;

  const handle = validateWaitlistHandle(payload.handle);
  if (!handle) {
    return error(400, 'bad_handle', 'handle must be 2-32 chars: letters, numbers, _ . -');
  }
  const contact =
    typeof payload.contact === 'string' && payload.contact.trim().length > 0
      ? payload.contact.trim().slice(0, 120)
      : null;
  const source =
    typeof payload.source === 'string' && payload.source.trim().length > 0
      ? payload.source.trim().slice(0, 40)
      : 'web';

  const existing = await env.DB.prepare('SELECT id FROM waitlist WHERE handle = ? COLLATE NOCASE')
    .bind(handle)
    .first<{ id: number }>();
  if (existing) {
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM waitlist').first<{ count: number }>();
    return json({ ok: true, already: true, position: 0, waitlistCount: count?.count ?? 0 });
  }

  await env.DB.prepare('INSERT INTO waitlist (handle, contact, source, created_at) VALUES (?, ?, ?, ?)')
    .bind(handle, contact, source, new Date().toISOString())
    .run();
  const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM waitlist').first<{ count: number }>();
  await env.DB.prepare('INSERT INTO events (ts, type, payload) VALUES (?, ?, ?)')
    .bind(new Date().toISOString(), 'waitlist.joined', JSON.stringify({ handle, source }))
    .run();

  return json({ ok: true, already: false, position: count?.count ?? 1, waitlistCount: count?.count ?? 1 }, 201);
}

async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'content-type',
        'access-control-max-age': '86400',
      },
    });
  }

  if (path.startsWith('/api/v1/geo')) {
    return handleGeoRequest(env, path, method);
  }
  if (
    path.startsWith('/api/v1/claims') ||
    path.startsWith('/api/v1/market') ||
    path.startsWith('/api/v1/jobs')
  ) {
    return handlePhase3Request(request, env, path, method);
  }
  if (
    path.startsWith('/api/v1/auth') ||
    path.startsWith('/api/v1/player') ||
    path === '/api/v1/survey' ||
    path === '/api/v1/harvest' ||
    path === '/api/v1/inventory' ||
    path === '/api/v1/schematics' ||
    path === '/api/v1/craft'
  ) {
    return handleGameRequest(request, env, path, method);
  }

  if (path === '/api/v1/health' && method === 'GET') {
    return json({ ok: true, service: 'lithopolis', version: '0.1.0', time: new Date().toISOString() });
  }
  if (path === '/api/v1/world/epoch' && method === 'GET') return handleEpoch(env);
  if (path === '/api/v1/world/summary' && method === 'GET') return handleSummary(env);
  if (path === '/api/v1/resources' && method === 'GET') return handleListResources(url, env);
  if (path === '/api/v1/zones' && method === 'GET') {
    return json({
      ok: true,
      city: CITY,
      zones: ZONES.map((zone) => ({
        id: zone.id,
        name: zone.name,
        kind: zone.kind,
        lat: zone.lat,
        lon: zone.lon,
        radiusKm: zone.radiusKm,
        classBias: zone.classBias,
      })),
      classes: RESOURCE_CLASSES.map((cls) => ({
        id: cls,
        label: CLASS_LABELS[cls],
        description: CLASS_PROFILES[cls].description,
        primary: CLASS_PROFILES[cls].primary,
      })),
    });
  }

  const resourceMatch = /^\/api\/v1\/resources\/([A-Za-z0-9-]+)$/.exec(path);
  if (resourceMatch && method === 'GET') {
    return handleResourceDetail(resourceMatch[1] as string, env);
  }
  const waveMatch = /^\/api\/v1\/waves\/([0-9-]+)$/.exec(path);
  if (waveMatch && method === 'GET') {
    return handleWave(waveMatch[1] as string, env);
  }
  if (path === '/api/v1/waitlist/count' && method === 'GET') {
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM waitlist').first<{ count: number }>();
    return json({ ok: true, count: count?.count ?? 0 });
  }
  if (path === '/api/v1/waitlist' && method === 'POST') {
    return handleWaitlistPost(request, env);
  }

  return error(404, 'not_found', `No route for ${method} ${path}`);
}

async function handleScheduled(env: Env): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  await ensureWave(env, currentEpochDay(now));
  await env.DB.prepare("UPDATE spawns SET state = 'EXPIRED' WHERE state = 'ACTIVE' AND expires_at <= ?")
    .bind(nowIso)
    .run();
  await env.DB.prepare("UPDATE spawns SET state = 'DEPLETED' WHERE state = 'ACTIVE' AND extracted_units >= pool_units")
    .run();
  await runPhase3Cron(env);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }
    try {
      return await handleRequest(request, env);
    } catch (err) {
      console.error('unhandled_error', err instanceof Error ? err.message : String(err));
      return error(500, 'internal_error', 'Something went wrong on the edge.');
    }
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(handleScheduled(env));
  },
} satisfies ExportedHandler<Env>;

export type { Spawn, SpawnPlanet, StatKey };

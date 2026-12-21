import {
  ENERGY_MAX,
  HARVEST_ENERGY,
  SCAN_TTL_MS,
  STARTER_CREDITS,
  STAT_KEYS,
  SURVEY_ENERGY,
  ZONES,
  craftQuality,
  getZone,
  harvestYield,
  planCraftConsumption,
  regenEnergy,
  shatterChance,
  starterGrants,
  type ResourceClass,
  type StatKey,
} from '@lithopolis/core';
import { error, json } from './http';
import {
  clearSessionCookie,
  createSession,
  destroySession,
  getSessionUser,
  hashPassword,
  sessionCookie,
  verifyPassword,
  type SessionUser,
} from './auth';

interface GameEnv {
  DB: D1Database;
  SESSION_SECRET?: string;
}

interface PlayerRow {
  id: number;
  username: string;
  password_hash: string;
  wallet_credits: number;
  energy: number;
  energy_max: number;
  zone_id: string;
  created_at: string;
  last_energy_tick: string;
}

interface LotRow {
  id: number;
  spawn_id: string;
  class: string;
  name: string;
  units: number;
  stats: string;
  acquired_at: string;
}

interface ItemRow {
  id: number;
  schematic_id: string;
  name: string;
  kind: string;
  quality: number;
  stats: string;
  condition_max: number;
  condition_current: number;
  provenance: string;
  created_at: string;
}

interface SchematicRow {
  id: string;
  name: string;
  kind: string;
  description: string;
  slots: string;
  base_quality: number;
  difficulty: number;
  unlocked_tier: number;
}

interface SchematicSlot {
  slot: number;
  class: ResourceClass;
  share: number;
  statWeights: Partial<Record<StatKey, number>>;
}

function requireSecret(env: GameEnv): string {
  if (!env.SESSION_SECRET) throw new Error('SESSION_SECRET not configured');
  return env.SESSION_SECRET;
}

async function getPlayer(env: GameEnv, userId: number): Promise<PlayerRow | null> {
  return env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(userId).first<PlayerRow>();
}

function parseStats(raw: string): Record<string, number> {
  try {
    const parsed = JSON.parse(raw) as Record<string, number>;
    const out: Record<string, number> = {};
    for (const key of STAT_KEYS) out[key] = parsed[key] ?? 0;
    return out;
  } catch {
    return Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
  }
}

function lotDto(row: LotRow): Record<string, unknown> {
  return {
    id: row.id,
    spawnId: row.spawn_id,
    class: row.class,
    name: row.name,
    units: row.units,
    stats: parseStats(row.stats),
    acquiredAt: row.acquired_at,
  };
}

function itemDto(row: ItemRow): Record<string, unknown> {
  return {
    id: row.id,
    schematicId: row.schematic_id,
    name: row.name,
    kind: row.kind,
    quality: row.quality,
    stats: parseStats(row.stats),
    conditionMax: row.condition_max,
    conditionCurrent: row.condition_current,
    provenance: JSON.parse(row.provenance),
    createdAt: row.created_at,
  };
}

async function currentEnergy(env: GameEnv, player: PlayerRow): Promise<{ energy: number; lastTickMs: number }> {
  const now = Date.now();
  const state = regenEnergy(now, {
    energy: player.energy,
    max: player.energy_max || ENERGY_MAX,
    lastTickMs: Date.parse(player.last_energy_tick) || now,
  });
  if (state.energy !== player.energy || state.lastTickMs !== Date.parse(player.last_energy_tick)) {
    await env.DB.prepare('UPDATE players SET energy = ?, last_energy_tick = ? WHERE id = ?')
      .bind(state.energy, new Date(state.lastTickMs).toISOString(), player.id)
      .run();
  }
  return { energy: state.energy, lastTickMs: state.lastTickMs };
}

async function spendEnergy(env: GameEnv, playerId: number, amount: number): Promise<boolean> {
  const result = await env.DB.prepare('UPDATE players SET energy = energy - ? WHERE id = ? AND energy >= ?')
    .bind(amount, playerId, amount)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

async function grantStarterItems(env: GameEnv, playerId: number): Promise<void> {
  const statements: D1PreparedStatement[] = [];
  for (const grant of starterGrants()) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO items (player_id, schematic_id, name, kind, quality, stats, condition_max, condition_current, provenance, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        playerId,
        grant.schematicId,
        grant.name,
        grant.kind,
        grant.quality,
        JSON.stringify(Object.fromEntries(STAT_KEYS.map((k) => [k, 0]))),
        grant.conditionMax,
        grant.conditionMax,
        JSON.stringify({ starter: true }),
        new Date().toISOString(),
      ),
    );
  }
  await env.DB.batch(statements);
}

async function handleRegister(request: Request, env: GameEnv): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(username)) {
    return error(400, 'bad_username', 'Username must be 3-24 chars: letters, numbers, _ -');
  }
  if (password.length < 8) return error(400, 'bad_password', 'Password must be at least 8 characters');

  const existing = await env.DB.prepare('SELECT id FROM players WHERE username = ? COLLATE NOCASE')
    .bind(username)
    .first();
  if (existing) return error(409, 'username_taken', 'That handle is already registered');

  const passwordHash = await hashPassword(password);
  const now = new Date().toISOString();
  const insert = await env.DB.prepare(
    `INSERT INTO players (username, password_hash, wallet_credits, energy, energy_max, zone_id, created_at, last_energy_tick)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(username, passwordHash, STARTER_CREDITS, ENERGY_MAX, ENERGY_MAX, 'downtown-core', now, now)
    .run();
  const playerId = Number(insert.meta.last_row_id);
  if (!playerId) return error(500, 'create_failed', 'Could not create player');
  await grantStarterItems(env, playerId);
  const token = await createSession(env, requireSecret(env), playerId);
  const player = await getPlayer(env, playerId);
  return new Response(
    JSON.stringify({ ok: true, player: player ? { id: player.id, username: player.username, zoneId: player.zone_id, credits: player.wallet_credits } : null }),
    { status: 201, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'set-cookie': sessionCookie(token, 60 * 60 * 24 * 30) } },
  );
}

async function handleLogin(request: Request, env: GameEnv): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const player = await env.DB.prepare('SELECT * FROM players WHERE username = ? COLLATE NOCASE')
    .bind(username)
    .first<PlayerRow>();
  if (!player) return error(401, 'bad_credentials', 'Invalid username or password');
  const ok = await verifyPassword(password, player.password_hash);
  if (!ok) return error(401, 'bad_credentials', 'Invalid username or password');
  const token = await createSession(env, requireSecret(env), player.id);
  return new Response(
    JSON.stringify({ ok: true, player: { id: player.id, username: player.username, zoneId: player.zone_id, credits: player.wallet_credits } }),
    { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'set-cookie': sessionCookie(token, 60 * 60 * 24 * 30) } },
  );
}

async function handleLogout(request: Request, env: GameEnv): Promise<Response> {
  await destroySession(env, request);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'set-cookie': clearSessionCookie() },
  });
}

async function handleMe(env: GameEnv, user: SessionUser): Promise<Response> {
  const player = await getPlayer(env, user.userId);
  if (!player) return error(401, 'unauthorized', 'Session no longer valid');
  const energy = await currentEnergy(env, player);
  const [lots, items, scans] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS c FROM inventory_lots WHERE player_id = ?').bind(user.userId).first<{ c: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS c FROM items WHERE player_id = ?').bind(user.userId).first<{ c: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS c FROM survey_scans WHERE player_id = ? AND expires_at > ?').bind(user.userId, new Date().toISOString()).first<{ c: number }>(),
  ]);
  return json({
    ok: true,
    player: {
      id: player.id,
      username: player.username,
      zoneId: player.zone_id,
      credits: player.wallet_credits,
      energy: energy.energy,
      energyMax: player.energy_max,
      lots: lots?.c ?? 0,
      items: items?.c ?? 0,
      scans: scans?.c ?? 0,
      createdAt: player.created_at,
    },
  });
}

async function handleMove(request: Request, env: GameEnv, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const zoneId = typeof body.zoneId === 'string' ? body.zoneId : '';
  if (!ZONES.some((z) => z.id === zoneId)) return error(400, 'bad_zone', 'Unknown zone');
  await env.DB.prepare('UPDATE players SET zone_id = ? WHERE id = ?').bind(zoneId, user.userId).run();
  return json({ ok: true, zoneId });
}

async function loadSpawnStats(env: GameEnv, ids: readonly string[]): Promise<Map<string, Record<string, number>>> {
  const out = new Map<string, Record<string, number>>();
  if (ids.length === 0) return out;
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const result = await env.DB.prepare(
      `SELECT spawn_id, stat, value FROM spawn_stats WHERE spawn_id IN (${Array.from({ length: chunk.length }, () => '?').join(',')})`,
    )
      .bind(...chunk)
      .all<{ spawn_id: string; stat: string; value: number }>();
    for (const row of result.results) {
      const record = out.get(row.spawn_id) ?? {};
      record[row.stat] = row.value;
      out.set(row.spawn_id, record);
    }
  }
  return out;
}

async function handleSurvey(request: Request, env: GameEnv, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const zoneId = typeof body.zoneId === 'string' ? body.zoneId : '';
  if (!ZONES.some((z) => z.id === zoneId)) return error(400, 'bad_zone', 'Unknown zone');

  const player = await getPlayer(env, user.userId);
  if (!player) return error(401, 'unauthorized', 'Session no longer valid');
  const energy = await currentEnergy(env, player);
  if (energy.energy < SURVEY_ENERGY) return error(400, 'low_energy', `Needs ${SURVEY_ENERGY} energy`);

  const tool = await env.DB.prepare(
    `SELECT id, quality FROM items WHERE player_id = ? AND schematic_id IN ('field-scanner','survey-kit') AND condition_current > 0 ORDER BY quality DESC LIMIT 1`,
  )
    .bind(user.userId)
    .first<{ id: number; quality: number }>();
  if (!tool) return error(400, 'no_tool', 'You need a Field Scanner with charges');

  const now = new Date();
  const nowIso = now.toISOString();
  const scanExpiry = new Date(Date.parse(nowIso) + SCAN_TTL_MS).toISOString();
  const rows = await env.DB.prepare(
    `SELECT s.id, s.name, s.class, s.quality_tier, s.composite, s.pool_units, s.extracted_units, s.expires_at, sp.peak_conc, sp.peak_x, sp.peak_y
     FROM spawns s JOIN spawn_planets sp ON sp.spawn_id = s.id
     WHERE sp.zone_id = ? AND s.state = 'ACTIVE' AND s.expires_at > ? AND s.extracted_units < s.pool_units
     ORDER BY sp.peak_conc DESC LIMIT 50`,
  )
    .bind(zoneId, nowIso)
    .all<{ id: string; name: string; class: string; quality_tier: number; composite: number; pool_units: number; extracted_units: number; expires_at: string; peak_conc: number; peak_x: number; peak_y: number }>();

  const stats = await loadSpawnStats(env, rows.results.map((r) => r.id));
  const scanStatements: D1PreparedStatement[] = [];
  for (const row of rows.results) {
    scanStatements.push(
      env.DB.prepare(
        `INSERT INTO survey_scans (player_id, spawn_id, concentration, scanned_at, expires_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(player_id, spawn_id) DO UPDATE SET concentration = excluded.concentration, scanned_at = excluded.scanned_at, expires_at = excluded.expires_at`,
      ).bind(user.userId, row.id, row.peak_conc, nowIso, scanExpiry),
    );
  }
  await env.DB.batch(scanStatements);
  await spendEnergy(env, user.userId, SURVEY_ENERGY);
  await env.DB.prepare('UPDATE items SET condition_current = condition_current - 1 WHERE id = ? AND condition_current > 0')
    .bind(tool.id)
    .run();

  const spawns = rows.results.map((row) => ({
    spawnId: row.id,
    name: row.name,
    class: row.class,
    qualityTier: row.quality_tier,
    composite: row.composite,
    stats: parseStatsObject(stats.get(row.id)),
    poolUnits: row.pool_units,
    remainingUnits: Math.max(0, row.pool_units - row.extracted_units),
    expiresAt: row.expires_at,
    concentration: row.peak_conc,
    peakX: row.peak_x,
    peakY: row.peak_y,
    scanExpiresAt: scanExpiry,
  }));

  return json({ ok: true, zoneId, asOf: nowIso, count: spawns.length, energy: Math.max(0, energy.energy - SURVEY_ENERGY), spawns });
}

function parseStatsObject(record: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of STAT_KEYS) out[key] = record?.[key] ?? 0;
  return out;
}

async function handleHarvest(request: Request, env: GameEnv, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const spawnId = typeof body.spawnId === 'string' ? body.spawnId : '';
  if (!spawnId) return error(400, 'bad_spawn', 'spawnId required');

  const player = await getPlayer(env, user.userId);
  if (!player) return error(401, 'unauthorized', 'Session no longer valid');
  const energy = await currentEnergy(env, player);
  if (energy.energy < HARVEST_ENERGY) return error(400, 'low_energy', `Needs ${HARVEST_ENERGY} energy`);

  const nowIso = new Date().toISOString();
  const scan = await env.DB.prepare(
    'SELECT concentration FROM survey_scans WHERE player_id = ? AND spawn_id = ? AND expires_at > ?',
  )
    .bind(user.userId, spawnId, nowIso)
    .first<{ concentration: number }>();
  if (!scan) return error(400, 'not_scanned', 'Survey this spawn first (scans last 24h)');

  const spawn = await env.DB.prepare(
    `SELECT s.id, s.name, s.class, s.pool_units, s.extracted_units, s.expires_at, s.state, sp.peak_conc, sp.zone_id
     FROM spawns s JOIN spawn_planets sp ON sp.spawn_id = s.id
     WHERE s.id = ? AND sp.zone_id = ?`,
  )
    .bind(spawnId, player.zone_id)
    .first<{ id: string; name: string; class: string; pool_units: number; extracted_units: number; expires_at: string; state: string; peak_conc: number; zone_id: string }>();
  if (!spawn) return error(400, 'out_of_zone', 'That spawn is not in your current district');
  if (spawn.state !== 'ACTIVE' || spawn.expires_at <= nowIso || spawn.extracted_units >= spawn.pool_units) {
    return error(400, 'spawn_gone', 'That spawn is depleted or expired');
  }

  const tool = await env.DB.prepare(
    `SELECT id, quality FROM items WHERE player_id = ? AND schematic_id IN ('hand-harvester','extraction-rig') AND condition_current > 0 ORDER BY quality DESC LIMIT 1`,
  )
    .bind(user.userId)
    .first<{ id: number; quality: number }>();
  if (!tool) return error(400, 'no_tool', 'You need a Hand Harvester with charges');

  const remaining = spawn.pool_units - spawn.extracted_units;
  const claimRow = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM claims WHERE player_id = ? AND zone_id = ? AND state = 'ACTIVE' AND expires_at > ?`,
  )
    .bind(user.userId, player.zone_id, nowIso)
    .first<{ c: number }>();
  const claimBonus = 1 + Math.min(0.5, 0.1 * (claimRow?.c ?? 0));
  const units = Math.min(remaining, Math.round(harvestYield(scan.concentration, tool.quality) * claimBonus));
  if (units <= 0) return error(400, 'no_yield', 'Nothing to harvest');

  const stats = parseStatsObject((await loadSpawnStats(env, [spawnId])).get(spawnId));
  await spendEnergy(env, user.userId, HARVEST_ENERGY);
  await env.DB.prepare('UPDATE spawns SET extracted_units = extracted_units + ? WHERE id = ? AND extracted_units + ? <= pool_units')
    .bind(units, spawnId, units)
    .run();
  await env.DB.prepare(
    `INSERT INTO inventory_lots (player_id, spawn_id, class, name, units, stats, acquired_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(user.userId, spawnId, spawn.class, spawn.name, units, JSON.stringify(stats), new Date().toISOString())
    .run();
  await env.DB.prepare('UPDATE items SET condition_current = condition_current - 1 WHERE id = ? AND condition_current > 0')
    .bind(tool.id)
    .run();

  return json({
    ok: true,
    spawnId,
    units,
    concentration: scan.concentration,
    energy: Math.max(0, energy.energy - HARVEST_ENERGY),
    lot: { spawnId, class: spawn.class, name: spawn.name, units, stats },
  });
}

async function handleInventory(env: GameEnv, user: SessionUser): Promise<Response> {
  const [lots, items, scans] = await Promise.all([
    env.DB.prepare('SELECT * FROM inventory_lots WHERE player_id = ? ORDER BY acquired_at DESC LIMIT 200').bind(user.userId).all<LotRow>(),
    env.DB.prepare('SELECT * FROM items WHERE player_id = ? ORDER BY created_at DESC LIMIT 200').bind(user.userId).all<ItemRow>(),
    env.DB.prepare('SELECT spawn_id, concentration, expires_at FROM survey_scans WHERE player_id = ? AND expires_at > ?').bind(user.userId, new Date().toISOString()).all<{ spawn_id: string; concentration: number; expires_at: string }>(),
  ]);
  return json({
    ok: true,
    lots: lots.results.map(lotDto),
    items: items.results.map(itemDto),
    scans: scans.results.map((s) => ({ spawnId: s.spawn_id, concentration: s.concentration, expiresAt: s.expires_at })),
  });
}

async function handleSchematics(env: GameEnv): Promise<Response> {
  const rows = await env.DB.prepare('SELECT * FROM schematics ORDER BY unlocked_tier ASC, id ASC').all<SchematicRow>();
  return json({
    ok: true,
    schematics: rows.results.map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      description: row.description,
      slots: JSON.parse(row.slots),
      baseQuality: row.base_quality,
      difficulty: row.difficulty,
      unlockedTier: row.unlocked_tier,
    })),
  });
}

async function handleCraft(request: Request, env: GameEnv, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const schematicId = typeof body.schematicId === 'string' ? body.schematicId : '';
  const slotsInput = Array.isArray(body.slots) ? (body.slots as { slot?: unknown; lotId?: unknown }[]) : [];
  const experimentPoints = typeof body.experimentPoints === 'number' ? Math.max(0, Math.min(20, Math.floor(body.experimentPoints))) : 0;
  if (!schematicId) return error(400, 'bad_schematic', 'schematicId required');

  const player = await getPlayer(env, user.userId);
  if (!player) return error(401, 'unauthorized', 'Session no longer valid');
  const energy = await currentEnergy(env, player);
  if (energy.energy < 8) return error(400, 'low_energy', 'Needs 8 energy');

  const schematic = await env.DB.prepare('SELECT * FROM schematics WHERE id = ?').bind(schematicId).first<SchematicRow>();
  if (!schematic) return error(404, 'not_found', 'Unknown schematic');
  const schematicSlots = JSON.parse(schematic.slots) as SchematicSlot[];
  if (slotsInput.length !== schematicSlots.length) {
    return error(400, 'bad_slots', `This schematic needs ${schematicSlots.length} material slots`);
  }

  const lotIds = slotsInput.map((s) => (typeof s.lotId === 'number' ? s.lotId : -1));
  if (lotIds.some((id) => id <= 0)) return error(400, 'bad_slots', 'Every slot needs a lotId');
  const lots = await env.DB.prepare(
    `SELECT * FROM inventory_lots WHERE player_id = ? AND id IN (${Array.from({ length: lotIds.length }, () => '?').join(',')})`,
  )
    .bind(user.userId, ...lotIds)
    .all<LotRow>();
  const lotsById = new Map(lots.results.map((l) => [l.id, l]));
  if (lotsById.size !== lotIds.length) return error(400, 'missing_lots', 'One or more lots not found');

  const consumptionInput = schematicSlots.map((slot, index) => {
    const lot = lotsById.get(lotIds[index] as number);
    if (!lot) return { share: slot.share, lotId: -1, lotUnits: 0 };
    return { share: slot.share, lotId: lot.id, lotUnits: lot.units };
  });
  const consumption = planCraftConsumption(consumptionInput);
  if (!Array.isArray(consumption)) return error(400, consumption.code, consumption.message);

  const craftSlots = schematicSlots.map((slot, index) => {
    const lot = lotsById.get(lotIds[index] as number);
    return { share: slot.share, stats: lot ? parseStats(lot.stats) : {} };
  });
  const combinedWeights: Partial<Record<StatKey, number>> = {};
  for (const slot of schematicSlots) {
    for (const [key, weight] of Object.entries(slot.statWeights)) {
      combinedWeights[key as StatKey] = (combinedWeights[key as StatKey] ?? 0) + (weight ?? 0) * slot.share;
    }
  }
  const quality = craftQuality(1000, craftSlots, combinedWeights, experimentPoints) / 1000;
  const rollBuffer = new Uint32Array(1);
  crypto.getRandomValues(rollBuffer);
  const roll = (rollBuffer[0] ?? 0) / 4294967296;
  const shattered = roll < shatterChance(experimentPoints, schematic.difficulty);

  const consumeStatements: D1PreparedStatement[] = [];
  for (const c of consumption) {
    consumeStatements.push(
      env.DB.prepare('UPDATE inventory_lots SET units = units - ? WHERE id = ? AND player_id = ? AND units >= ?')
        .bind(c.amount, c.lotId, user.userId, c.amount),
    );
  }
  await env.DB.batch(consumeStatements);
  await spendEnergy(env, user.userId, 8);

  if (shattered) {
    return json({ ok: true, shattered: true, quality, experimentPoints, energy: Math.max(0, energy.energy - 8) });
  }

  const itemStats: Record<string, number> = {};
  for (const key of STAT_KEYS) {
    let total = 0;
    let shareSum = 0;
    schematicSlots.forEach((slot, index) => {
      const lot = lotsById.get(lotIds[index] as number);
      if (!lot) return;
      const weight = slot.statWeights[key] ?? 0;
      total += weight * slot.share * ((parseStats(lot.stats)[key] ?? 0) / 1000);
      shareSum += slot.share;
    });
    itemStats[key] = Math.round(shareSum > 0 ? (total / shareSum) * quality * 1000 : 0);
  }

  const conditionMax = schematic.kind === 'tool'
    ? Math.round(20 + quality * 80)
    : Math.round(100 + quality * 400);
  const provenance = {
    schematicId: schematic.id,
    experimentPoints,
    slots: schematicSlots.map((slot, index) => {
      const lot = lotsById.get(lotIds[index] as number);
      const consumed = consumption.find((c) => c.lotId === lot?.id);
      return {
        class: slot.class,
        share: slot.share,
        lotId: lot?.id ?? null,
        name: lot?.name ?? null,
        amount: consumed?.amount ?? 0,
        stats: lot ? parseStats(lot.stats) : null,
      };
    }),
  };
  const insert = await env.DB.prepare(
    `INSERT INTO items (player_id, schematic_id, name, kind, quality, stats, condition_max, condition_current, provenance, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(user.userId, schematic.id, schematic.name, schematic.kind, quality, JSON.stringify(itemStats), conditionMax, conditionMax, JSON.stringify(provenance), new Date().toISOString())
    .run();

  return json({
    ok: true,
    shattered: false,
    quality,
    experimentPoints,
    energy: Math.max(0, energy.energy - 8),
    item: {
      id: Number(insert.meta.last_row_id),
      schematicId: schematic.id,
      name: schematic.name,
      kind: schematic.kind,
      quality,
      stats: itemStats,
      conditionMax,
      conditionCurrent: conditionMax,
      provenance,
    },
  });
}

export async function handleGameRequest(
  request: Request,
  env: GameEnv,
  path: string,
  method: string,
): Promise<Response> {
  const user = await getSessionUser(env, request, env.SESSION_SECRET);
  const publicRoutes = new Set(['/api/v1/auth/register', '/api/v1/auth/login', '/api/v1/auth/me', '/api/v1/schematics', '/api/v1/geo/manifest']);

  try {
    if (path === '/api/v1/auth/register' && method === 'POST') return handleRegister(request, env);
    if (path === '/api/v1/auth/login' && method === 'POST') return handleLogin(request, env);
    if (path === '/api/v1/auth/logout' && method === 'POST') return handleLogout(request, env);
    if (path === '/api/v1/auth/me' && method === 'GET') {
      if (!user) return error(401, 'unauthorized', 'Not signed in');
      return handleMe(env, user);
    }
    if (path === '/api/v1/schematics' && method === 'GET') return handleSchematics(env);

    if (!user) return error(401, 'unauthorized', 'Sign in to play');
    if (path === '/api/v1/player/state' && method === 'GET') return handleMe(env, user);
    if (path === '/api/v1/player/move' && method === 'POST') return handleMove(request, env, user);
    if (path === '/api/v1/survey' && method === 'POST') return handleSurvey(request, env, user);
    if (path === '/api/v1/harvest' && method === 'POST') return handleHarvest(request, env, user);
    if (path === '/api/v1/inventory' && method === 'GET') return handleInventory(env, user);
    if (path === '/api/v1/craft' && method === 'POST') return handleCraft(request, env, user);

    return error(404, 'not_found', `No route for ${method} ${path}`);
  } catch (err) {
    console.error('game_error', err instanceof Error ? err.message : String(err));
    return error(500, 'internal_error', 'Something went wrong in the game layer.');
  }
}

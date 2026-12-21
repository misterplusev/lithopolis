import {
  RESOURCE_CLASSES,
  ZONES,
  currentEpochDay,
  makeRng,
  type ResourceClass,
} from '@lithopolis/core';
import { cellKey, inZoneBounds, parseCellKey, ZONE_HEX_RADIUS } from '@lithopolis/core';
import { error, json } from './http';
import { getSessionUser, type SessionUser } from './auth';

interface Env {
  DB: D1Database;
  SESSION_SECRET?: string;
}

const CLAIM_STAKE = 50;
const CLAIM_UPKEEP = 15;
const CLAIM_HOURS = 24;
const MARKET_TAX = 0.05;
const HARVEST_TOOLS = ['hand-harvester', 'extraction-rig'];

const JOB_SCHEMATICS = ['field-scanner', 'hand-harvester', 'camp-forge', 'utility-blade', 'survey-kit', 'extraction-rig'];

const DELIVER_TITLES = ['Dead Drop', 'Night Haul', 'Cold Delivery', 'Back-Alley Freight', 'The Drop'];
const RACKET_TITLES = ['Protection Run', 'Collections', 'Turf Tax', 'Strong-Arm Sale', 'The Shakedown'];
const CRAFT_TITLES = ['Commission', 'Custom Order', 'Forge Contract', 'Standing Order'];

function nowIso(): string {
  return new Date().toISOString();
}

async function getPlayer(env: Env, userId: number) {
  return env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(userId).first<{
    id: number;
    username: string;
    wallet_credits: number;
    energy: number;
  }>();
}

async function requireUser(env: Env, request: Request): Promise<SessionUser | Response> {
  const user = await getSessionUser(env, request, env.SESSION_SECRET);
  if (!user) return error(401, 'unauthorized', 'Sign in to play');
  return user;
}

function isUser(value: SessionUser | Response): value is SessionUser {
  return !(value instanceof Response);
}

// ===================== CLAIMS =====================

async function zoneAvgConcentration(env: Env, zoneId: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COALESCE(AVG(sp.peak_conc), 0) AS avg
     FROM spawns s JOIN spawn_planets sp ON sp.spawn_id = s.id
     WHERE sp.zone_id = ? AND s.state = 'ACTIVE' AND s.expires_at > ? AND s.extracted_units < s.pool_units`,
  )
    .bind(zoneId, nowIso())
    .first<{ avg: number }>();
  return row?.avg ?? 0;
}

async function handleClaimList(env: Env, user: SessionUser, url: URL): Promise<Response> {
  const zoneId = url.searchParams.get('zoneId') ?? 'downtown-core';
  if (!ZONES.some((z) => z.id === zoneId)) return error(400, 'bad_zone', 'Unknown zone');
  const [mine, all] = await Promise.all([
    env.DB.prepare(
      `SELECT c.*, p.username FROM claims c JOIN players p ON p.id = c.player_id
       WHERE c.player_id = ? AND c.zone_id = ? AND c.state = 'ACTIVE' AND c.expires_at > ?`,
    )
      .bind(user.userId, zoneId, nowIso())
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT c.q, c.r, c.state, c.expires_at, p.username FROM claims c JOIN players p ON p.id = c.player_id
       WHERE c.zone_id = ? AND c.state = 'ACTIVE' AND c.expires_at > ?`,
    )
      .bind(zoneId, nowIso())
      .all<Record<string, unknown>>(),
  ]);
  return json({
    ok: true,
    zoneId,
    hexRadius: ZONE_HEX_RADIUS,
    avgConcentration: Math.round(await zoneAvgConcentration(env, zoneId)),
    mine: mine.results.map((c) => ({ q: c.q, r: c.r, key: cellKey({ q: Number(c.q), r: Number(c.r) }), username: c.username, expiresAt: c.expires_at })),
    turf: all.results.map((c) => ({ q: c.q, r: c.r, key: cellKey({ q: Number(c.q), r: Number(c.r) }), username: c.username, expiresAt: c.expires_at })),
  });
}

async function handleClaimPlace(request: Request, env: Env, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const zoneId = typeof body.zoneId === 'string' ? body.zoneId : '';
  const key = typeof body.cell === 'string' ? body.cell : '';
  if (!ZONES.some((z) => z.id === zoneId)) return error(400, 'bad_zone', 'Unknown zone');
  const coord = parseCellKey(key);
  if (!coord) return error(400, 'bad_cell', 'cell must be "q,r"');
  if (!inZoneBounds(coord)) return error(400, 'out_of_bounds', 'Cell is outside the district');

  const player = await getPlayer(env, user.userId);
  if (!player) return error(401, 'unauthorized', 'Session no longer valid');
  if (player.wallet_credits < CLAIM_STAKE) return error(400, 'no_credits', `Stake is ${CLAIM_STAKE} credits`);
  if (player.energy < 5) return error(400, 'low_energy', 'Needs 5 energy');

  const tool = await env.DB.prepare(
    `SELECT id FROM items WHERE player_id = ? AND schematic_id IN (${HARVEST_TOOLS.map(() => '?').join(',')}) AND condition_current > 0 ORDER BY quality DESC LIMIT 1`,
  )
    .bind(user.userId, ...HARVEST_TOOLS)
    .first<{ id: number }>();
  if (!tool) return error(400, 'no_tool', 'You need a harvester with charges to claim turf');

  const existing = await env.DB.prepare(
    `SELECT id FROM claims WHERE zone_id = ? AND q = ? AND r = ? AND state = 'ACTIVE' AND expires_at > ?`,
  )
    .bind(zoneId, coord.q, coord.r, nowIso())
    .first();
  if (existing) return error(409, 'claimed', 'That cell is already claimed');

  const now = new Date();
  const expires = new Date(now.getTime() + CLAIM_HOURS * 3_600_000).toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE players SET wallet_credits = wallet_credits - ?, energy = energy - 5 WHERE id = ?')
      .bind(CLAIM_STAKE, user.userId),
    env.DB.prepare('UPDATE items SET condition_current = condition_current - 1 WHERE id = ? AND condition_current > 0')
      .bind(tool.id),
    env.DB.prepare(
      `INSERT INTO claims (player_id, zone_id, q, r, harvester_item_id, stake_credits, upkeep_credits, created_at, expires_at, state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
    ).bind(user.userId, zoneId, coord.q, coord.r, tool.id, CLAIM_STAKE, CLAIM_UPKEEP, nowIso(), expires),
    env.DB.prepare('INSERT INTO ledger (ts, kind, actor_id, credits, ref) VALUES (?, ?, ?, ?, ?)')
      .bind(nowIso(), 'claim.stake', user.userId, -CLAIM_STAKE, `${zoneId}:${key}`),
  ]);

  return json({ ok: true, zoneId, cell: key, stake: CLAIM_STAKE, upkeep: CLAIM_UPKEEP, expiresAt: expires });
}

async function handleClaimCollect(env: Env, user: SessionUser): Promise<Response> {
  const claims = await env.DB.prepare(
    `SELECT c.id, c.zone_id FROM claims c
     WHERE c.player_id = ? AND c.state = 'ACTIVE' AND c.expires_at > ?`,
  )
    .bind(user.userId, nowIso())
    .all<{ id: number; zone_id: string }>();
  if (claims.results.length === 0) return error(400, 'no_claims', 'No active claims to collect from');

  let income = 0;
  for (const claim of claims.results) {
    const avg = await zoneAvgConcentration(env, claim.zone_id);
    income += Math.max(5, Math.round((avg / 1000) * 30));
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE players SET wallet_credits = wallet_credits + ? WHERE id = ?').bind(income, user.userId),
    env.DB.prepare('INSERT INTO ledger (ts, kind, actor_id, credits, ref) VALUES (?, ?, ?, ?, ?)')
      .bind(nowIso(), 'claim.income', user.userId, income, `${claims.results.length} claims`),
  ]);
  return json({ ok: true, income, claims: claims.results.length });
}

async function processClaims(env: Env): Promise<void> {
  const now = nowIso();
  const due = await env.DB.prepare(
    `SELECT id, player_id, zone_id, q, r, upkeep_credits FROM claims WHERE state = 'ACTIVE' AND expires_at <= ?`,
  )
    .bind(now)
    .all<{ id: number; player_id: number; zone_id: string; q: number; r: number; upkeep_credits: number }>();

  const statements: D1PreparedStatement[] = [];
  for (const claim of due.results) {
    const player = await getPlayer(env, claim.player_id);
    const key = `${claim.zone_id}:${claim.q},${claim.r}`;
    if (player && player.wallet_credits >= claim.upkeep_credits) {
      const expires = new Date(Date.parse(now) + CLAIM_HOURS * 3_600_000).toISOString();
      statements.push(
        env.DB.prepare('UPDATE players SET wallet_credits = wallet_credits - ? WHERE id = ?').bind(claim.upkeep_credits, claim.player_id),
        env.DB.prepare('UPDATE claims SET expires_at = ? WHERE id = ?').bind(expires, claim.id),
        env.DB.prepare('INSERT INTO ledger (ts, kind, actor_id, credits, ref) VALUES (?, ?, ?, ?, ?)')
          .bind(now, 'claim.upkeep', claim.player_id, -claim.upkeep_credits, key),
      );
    } else {
      statements.push(env.DB.prepare("UPDATE claims SET state = 'DECAYED' WHERE id = ?").bind(claim.id));
    }
  }
  if (statements.length) await env.DB.batch(statements);
}

// ===================== MARKET =====================

async function handleMarketListings(env: Env, url: URL): Promise<Response> {
  const kind = url.searchParams.get('kind');
  const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '50', 10) || 50));
  const where = ["l.status = 'OPEN'"];
  const binds: unknown[] = [];
  if (kind === 'lot' || kind === 'item') {
    where.push('l.kind = ?');
    binds.push(kind);
  }
  const rows = await env.DB.prepare(
    `SELECT l.id, l.kind, l.ref_id, l.price_credits, l.created_at, p.username AS seller,
            lot.name AS lot_name, lot.class AS lot_class, lot.units AS lot_units, lot.stats AS lot_stats, lot.spawn_id,
            it.name AS item_name, it.quality AS item_quality, it.kind AS item_kind, it.condition_current, it.stats AS item_stats
     FROM listings l
     JOIN players p ON p.id = l.seller_id
     LEFT JOIN inventory_lots lot ON l.kind = 'lot' AND lot.id = l.ref_id
     LEFT JOIN items it ON l.kind = 'item' AND it.id = l.ref_id
     WHERE ${where.join(' AND ')}
     ORDER BY l.price_credits ASC, l.id ASC LIMIT ?`,
  )
    .bind(...binds, limit)
    .all<Record<string, unknown>>();

  const listings = rows.results
    .map((row) => {
      if (row.kind === 'lot') {
        return {
          id: row.id,
          kind: 'lot',
          refId: row.ref_id,
          seller: row.seller,
          price: row.price_credits,
          createdAt: row.created_at,
          name: row.lot_name,
          class: row.lot_class,
          units: row.lot_units,
          stats: JSON.parse(String(row.lot_stats ?? '{}')),
          spawnId: row.spawn_id,
        };
      }
      return {
        id: row.id,
        kind: 'item',
        refId: row.ref_id,
        seller: row.seller,
        price: row.price_credits,
        createdAt: row.created_at,
        name: row.item_name,
        itemKind: row.item_kind,
        quality: row.item_quality,
        condition: row.condition_current,
        stats: JSON.parse(String(row.item_stats ?? '{}')),
      };
    })
    .filter((l) => l.name); // drop orphaned listings
  return json({ ok: true, count: listings.length, listings });
}

async function handleMarketList(request: Request, env: Env, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const kind = body.kind;
  const refId = typeof body.refId === 'number' ? body.refId : -1;
  const price = typeof body.price === 'number' ? Math.floor(body.price) : -1;
  if (kind !== 'lot' && kind !== 'item') return error(400, 'bad_kind', 'kind must be lot or item');
  if (refId <= 0) return error(400, 'bad_ref', 'refId required');
  if (price < 1 || price > 1_000_000) return error(400, 'bad_price', 'Price must be 1-1,000,000');

  const table = kind === 'lot' ? 'inventory_lots' : 'items';
  const owned = await env.DB.prepare(`SELECT id FROM ${table} WHERE id = ? AND player_id = ?`)
    .bind(refId, user.userId)
    .first();
  if (!owned) return error(404, 'not_owned', 'You do not own that');

  const existing = await env.DB.prepare(
    `SELECT id FROM listings WHERE kind = ? AND ref_id = ? AND status = 'OPEN'`,
  )
    .bind(kind, refId)
    .first();
  if (existing) return error(409, 'already_listed', 'Already on the market');

  const insert = await env.DB.prepare(
    `INSERT INTO listings (seller_id, kind, ref_id, price_credits, created_at, status) VALUES (?, ?, ?, ?, ?, 'OPEN')`,
  )
    .bind(user.userId, kind, refId, price, nowIso())
    .run();
  return json({ ok: true, id: Number(insert.meta.last_row_id), kind, refId, price });
}

async function handleMarketUnlist(request: Request, env: Env, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const listingId = typeof body.listingId === 'number' ? body.listingId : -1;
  const result = await env.DB.prepare(
    `UPDATE listings SET status = 'CANCELLED' WHERE id = ? AND seller_id = ? AND status = 'OPEN'`,
  )
    .bind(listingId, user.userId)
    .run();
  if ((result.meta.changes ?? 0) === 0) return error(404, 'not_found', 'Listing not found or not yours');
  return json({ ok: true });
}

async function handleMarketBuy(request: Request, env: Env, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const listingId = typeof body.listingId === 'number' ? body.listingId : -1;
  const listing = await env.DB.prepare(`SELECT * FROM listings WHERE id = ? AND status = 'OPEN'`)
    .bind(listingId)
    .first<{ id: number; seller_id: number; kind: string; ref_id: number; price_credits: number }>();
  if (!listing) return error(404, 'not_found', 'Listing not available');
  if (listing.seller_id === user.userId) return error(400, 'self_buy', 'Cannot buy your own listing');

  const buyer = await getPlayer(env, user.userId);
  if (!buyer) return error(401, 'unauthorized', 'Session no longer valid');
  const tax = Math.round(listing.price_credits * MARKET_TAX);
  const sellerPayout = listing.price_credits - tax;
  if (buyer.wallet_credits < listing.price_credits) return error(400, 'no_credits', 'Not enough credits');

  const table = listing.kind === 'lot' ? 'inventory_lots' : 'items';
  const owned = await env.DB.prepare(`SELECT id FROM ${table} WHERE id = ? AND player_id = ?`)
    .bind(listing.ref_id, listing.seller_id)
    .first();
  if (!owned) return error(410, 'gone', 'Item is no longer available');

  await env.DB.batch([
    env.DB.prepare('UPDATE players SET wallet_credits = wallet_credits - ? WHERE id = ? AND wallet_credits >= ?')
      .bind(listing.price_credits, user.userId, listing.price_credits),
    env.DB.prepare('UPDATE players SET wallet_credits = wallet_credits + ? WHERE id = ?').bind(sellerPayout, listing.seller_id),
    env.DB.prepare(`UPDATE ${table} SET player_id = ? WHERE id = ? AND player_id = ?`).bind(user.userId, listing.ref_id, listing.seller_id),
    env.DB.prepare("UPDATE listings SET status = 'SOLD' WHERE id = ?").bind(listingId),
    env.DB.prepare('INSERT INTO ledger (ts, kind, actor_id, counterparty_id, credits, ref) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(nowIso(), 'market.buy', user.userId, listing.seller_id, -listing.price_credits, `listing:${listingId}`),
    env.DB.prepare('INSERT INTO ledger (ts, kind, actor_id, counterparty_id, credits, ref) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(nowIso(), 'market.sell', listing.seller_id, user.userId, sellerPayout, `listing:${listingId}`),
    env.DB.prepare('INSERT INTO ledger (ts, kind, actor_id, credits, ref) VALUES (?, ?, ?, ?, ?)')
      .bind(nowIso(), 'market.tax', null, -tax, `listing:${listingId}`),
  ]);

  return json({ ok: true, listingId, price: listing.price_credits, tax });
}

// ===================== JOBS =====================

function generateJob(day: string, zoneId: string, index: number) {
  const rng = makeRng(`lithopolis-jobs:${day}:${zoneId}:${index}`);
  const typeRoll = rng.next();
  const expires = new Date(Date.parse(`${day}T00:05:00.000Z`) + 86_400_000).toISOString();
  if (typeRoll < 0.4) {
    const cls = rng.pick(RESOURCE_CLASSES);
    const units = rng.int(20, 80);
    const reward = units * 3 + 20;
    return {
      zoneId,
      jobDay: day,
      type: 'deliver',
      title: rng.pick(DELIVER_TITLES),
      brief: `Someone downtown needs ${units} units of ${cls}. No questions. Bring it to the drop and get paid.`,
      requirement: JSON.stringify({ class: cls, units }),
      rewardCredits: reward,
      expiresAt: expires,
    };
  }
  if (typeRoll < 0.7) {
    const schematicId = rng.pick(JOB_SCHEMATICS);
    const reward = rng.int(60, 140);
    return {
      zoneId,
      jobDay: day,
      type: 'craft',
      title: rng.pick(CRAFT_TITLES),
      brief: `A fixer wants a ${schematicId.replaceAll('-', ' ')} on the table. Have one ready and they'll pay.`,
      requirement: JSON.stringify({ schematicId }),
      rewardCredits: reward,
      expiresAt: expires,
    };
  }
  const cls = rng.pick(RESOURCE_CLASSES);
  const units = rng.int(10, 40);
  const tip = rng.int(15, 50);
  return {
    zoneId,
    jobDay: day,
    type: 'racket',
    title: rng.pick(RACKET_TITLES),
    brief: `Move ${units} units of ${cls} through the neighborhood. The locals expect a cut. Tip included.`,
    requirement: JSON.stringify({ class: cls, units, tip }),
    rewardCredits: units * 2 + tip,
    expiresAt: expires,
  };
}

async function ensureJobs(env: Env, day: string): Promise<void> {
  for (const zone of ZONES) {
    const existing = await env.DB.prepare('SELECT COUNT(*) AS c FROM jobs WHERE job_day = ? AND zone_id = ?')
      .bind(day, zone.id)
      .first<{ c: number }>();
    if ((existing?.c ?? 0) > 0) continue;
    const count = 3 + Math.floor(Math.random() * 2); // 3-4 jobs (deterministic content, random count acceptable)
    const statements: D1PreparedStatement[] = [];
    for (let i = 0; i < count; i++) {
      const job = generateJob(day, zone.id, i);
      statements.push(
        env.DB.prepare(
          `INSERT INTO jobs (zone_id, job_day, type, title, brief, requirement, reward_credits, expires_at, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
        ).bind(job.zoneId, job.jobDay, job.type, job.title, job.brief, job.requirement, job.rewardCredits, job.expiresAt),
      );
    }
    await env.DB.batch(statements);
  }
}

async function handleJobList(env: Env, user: SessionUser, url: URL): Promise<Response> {
  const zoneId = url.searchParams.get('zoneId') ?? 'downtown-core';
  const scope = url.searchParams.get('scope') ?? 'open';
  const day = currentEpochDay();
  await ensureJobs(env, day);

  let rows;
  if (scope === 'mine') {
    rows = await env.DB.prepare(
      `SELECT * FROM jobs WHERE accepted_by = ? AND status IN ('ACCEPTED') ORDER BY expires_at ASC`,
    )
      .bind(user.userId)
      .all<Record<string, unknown>>();
  } else {
    rows = await env.DB.prepare(
      `SELECT * FROM jobs WHERE zone_id = ? AND job_day = ? AND status = 'OPEN' AND expires_at > ? ORDER BY reward_credits DESC`,
    )
      .bind(zoneId, day, nowIso())
      .all<Record<string, unknown>>();
  }

  const jobs = rows.results.map((row) => ({
    id: row.id,
    zoneId: row.zone_id,
    type: row.type,
    title: row.title,
    brief: row.brief,
    requirement: JSON.parse(String(row.requirement)),
    reward: row.reward_credits,
    expiresAt: row.expires_at,
    status: row.status,
    acceptedBy: row.accepted_by,
  }));
  return json({ ok: true, zoneId, day, scope, count: jobs.length, jobs });
}

async function handleJobAccept(request: Request, env: Env, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const jobId = typeof body.jobId === 'number' ? body.jobId : -1;
  const result = await env.DB.prepare(
    `UPDATE jobs SET accepted_by = ?, accepted_at = ?, status = 'ACCEPTED'
     WHERE id = ? AND status = 'OPEN' AND expires_at > ?`,
  )
    .bind(user.userId, nowIso(), jobId, nowIso())
    .run();
  if ((result.meta.changes ?? 0) === 0) return error(404, 'not_available', 'Job is not open or has expired');
  return json({ ok: true });
}

async function handleJobComplete(request: Request, env: Env, user: SessionUser): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'bad_json', 'Body must be JSON');
  }
  const jobId = typeof body.jobId === 'number' ? body.jobId : -1;
  const job = await env.DB.prepare(`SELECT * FROM jobs WHERE id = ? AND accepted_by = ? AND status = 'ACCEPTED'`)
    .bind(jobId, user.userId)
    .first<{ id: number; type: string; requirement: string; reward_credits: number; expires_at: string }>();
  if (!job) return error(404, 'not_accepted', 'You have not accepted this job');
  if (job.expires_at <= nowIso()) return error(400, 'expired', 'Job has expired');

  const requirement = JSON.parse(job.requirement) as { class?: ResourceClass; units?: number; schematicId?: string };
  const statements: D1PreparedStatement[] = [];

  if (job.type === 'craft') {
    const owned = await env.DB.prepare(
      `SELECT id FROM items WHERE player_id = ? AND schematic_id = ? AND condition_current > 0 LIMIT 1`,
    )
      .bind(user.userId, requirement.schematicId)
      .first();
    if (!owned) return error(400, 'missing_item', `You do not have a ${requirement.schematicId} ready`);
  } else {
    const need = requirement.units ?? 0;
    const lots = await env.DB.prepare(
      `SELECT id, units FROM inventory_lots WHERE player_id = ? AND class = ? AND units > 0 ORDER BY units DESC`,
    )
      .bind(user.userId, requirement.class)
      .all<{ id: number; units: number }>();
    let have = 0;
    for (const lot of lots.results) have += lot.units;
    if (have < need) return error(400, 'missing_units', `Need ${need} units of ${requirement.class}, have ${have}`);
    let remaining = need;
    for (const lot of lots.results) {
      if (remaining <= 0) break;
      const take = Math.min(lot.units, remaining);
      statements.push(
        env.DB.prepare('UPDATE inventory_lots SET units = units - ? WHERE id = ? AND player_id = ? AND units >= ?')
          .bind(take, lot.id, user.userId, take),
      );
      remaining -= take;
    }
  }

  statements.push(
    env.DB.prepare('UPDATE players SET wallet_credits = wallet_credits + ? WHERE id = ?').bind(job.reward_credits, user.userId),
    env.DB.prepare("UPDATE jobs SET status = 'COMPLETED', completed_at = ? WHERE id = ?").bind(nowIso(), jobId),
    env.DB.prepare('INSERT INTO ledger (ts, kind, actor_id, credits, ref) VALUES (?, ?, ?, ?, ?)')
      .bind(nowIso(), 'job.reward', user.userId, job.reward_credits, `job:${jobId}`),
  );
  await env.DB.batch(statements);
  return json({ ok: true, reward: job.reward_credits, type: job.type });
}

async function expireJobs(env: Env): Promise<void> {
  await env.DB.prepare(
    `UPDATE jobs SET status = 'EXPIRED' WHERE status IN ('OPEN', 'ACCEPTED') AND expires_at <= ?`,
  )
    .bind(nowIso())
    .run();
}

// ===================== ROUTER =====================

export async function handlePhase3Request(request: Request, env: Env, path: string, method: string): Promise<Response> {
  const user = await requireUser(env, request);
  if (!isUser(user)) return user;
  const url = new URL(request.url);

  try {
    if (path === '/api/v1/claims' && method === 'GET') return handleClaimList(env, user, url);
    if (path === '/api/v1/claims/place' && method === 'POST') return handleClaimPlace(request, env, user);
    if (path === '/api/v1/claims/collect' && method === 'POST') return handleClaimCollect(env, user);

    if (path === '/api/v1/market/listings' && method === 'GET') return handleMarketListings(env, url);
    if (path === '/api/v1/market/list' && method === 'POST') return handleMarketList(request, env, user);
    if (path === '/api/v1/market/unlist' && method === 'POST') return handleMarketUnlist(request, env, user);
    if (path === '/api/v1/market/buy' && method === 'POST') return handleMarketBuy(request, env, user);

    if (path === '/api/v1/jobs' && method === 'GET') return handleJobList(env, user, url);
    if (path === '/api/v1/jobs/accept' && method === 'POST') return handleJobAccept(request, env, user);
    if (path === '/api/v1/jobs/complete' && method === 'POST') return handleJobComplete(request, env, user);

    return error(404, 'not_found', `No route for ${method} ${path}`);
  } catch (err) {
    console.error('phase3_error', err instanceof Error ? err.message : String(err));
    return error(500, 'internal_error', 'Something went wrong in the economy layer.');
  }
}

export async function runPhase3Cron(env: Env): Promise<void> {
  await ensureJobs(env, currentEpochDay());
  await processClaims(env);
  await expireJobs(env);
}

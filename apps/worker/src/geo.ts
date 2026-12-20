import { error, json } from './http';

interface GeoEnv {
  DB: D1Database;
}

export async function handleGeoRequest(env: GeoEnv, path: string, method: string): Promise<Response> {
  if (method !== 'GET') return error(405, 'method_not_allowed', 'Geo tiles are read-only');

  if (path === '/api/v1/geo/manifest') {
    const rows = await env.DB.prepare(
      'SELECT zone_id, version, updated_at FROM geo_tiles ORDER BY zone_id ASC',
    ).all<{ zone_id: string; version: number; updated_at: string }>();
    return json({
      ok: true,
      city: 'Seattle',
      count: rows.results.length,
      zones: rows.results.map((r) => ({ zoneId: r.zone_id, version: r.version, updatedAt: r.updated_at })),
    });
  }

  const match = /^\/api\/v1\/geo\/([a-z0-9-]+)$/.exec(path);
  if (match) {
    const zoneId = match[1] as string;
    const row = await env.DB.prepare('SELECT data, version, updated_at FROM geo_tiles WHERE zone_id = ?')
      .bind(zoneId)
      .first<{ data: string; version: number; updated_at: string }>();
    if (!row) return error(404, 'not_found', `No geo tile for ${zoneId}`);
    return new Response(row.data, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'access-control-allow-origin': '*',
        'cache-control': 'public, max-age=3600',
      },
    });
  }

  return error(404, 'not_found', `No route for ${method} ${path}`);
}

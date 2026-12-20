#!/usr/bin/env node
/**
 * LITHOPOLIS geo-tile builder.
 * Pulls real OSM geometry for each Seattle launch zone via Overpass API,
 * projects to local meters, simplifies, and (optionally) upserts into D1.
 *
 * Usage:
 *   node scripts/geo/build.mjs                 # build all, no upload
 *   node scripts/geo/build.mjs --zone downtown-core
 *   node scripts/geo/build.mjs --upload        # build all + upsert to D1
 *
 * Env for --upload: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OVERPASS_ENDPOINTS = [
  process.env.OVERPASS_URL,
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
].filter(Boolean);
const D1_DB_ID = 'cb04e466-d3fc-403e-b21a-fc1625c63583';
const TILE_VERSION = 1;

const ZONES = [
  { id: 'downtown-core', name: 'Downtown & Pike Place', lat: 47.6097, lon: -122.3373, radiusKm: 1.2 },
  { id: 'south-lake-union', name: 'South Lake Union', lat: 47.6235, lon: -122.3365, radiusKm: 1.3 },
  { id: 'university-district', name: 'University District', lat: 47.659, lon: -122.3132, radiusKm: 1.2 },
  { id: 'elliot-bay', name: 'Elliott Bay Waterfront', lat: 47.612, lon: -122.343, radiusKm: 1.7 },
  { id: 'georgetown-sodo', name: 'Georgetown & SODO', lat: 47.552, lon: -122.333, radiusKm: 1.9 },
  { id: 'fremont-ballard', name: 'Fremont & Ballard', lat: 47.65, lon: -122.35, radiusKm: 1.6 },
];

const ROAD_CLASSES = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
]);

function bboxFor(zone) {
  const dLat = (zone.radiusKm * 1.15) / 110.54;
  const dLon = (zone.radiusKm * 1.15) / (111.32 * Math.cos((zone.lat * Math.PI) / 180));
  return {
    south: zone.lat - dLat,
    north: zone.lat + dLat,
    west: zone.lon - dLon,
    east: zone.lon + dLon,
  };
}

function project(lat, lon, zone) {
  const x = (lon - zone.lon) * 111320 * Math.cos((zone.lat * Math.PI) / 180);
  const y = (lat - zone.lat) * 110540;
  return [Math.round(x), Math.round(y)];
}

function simplify(points, maxPoints) {
  if (points.length <= maxPoints) return points;
  const stride = Math.ceil(points.length / maxPoints);
  const out = [];
  for (let i = 0; i < points.length; i += stride) out.push(points[i]);
  const last = points[points.length - 1];
  const outLast = out[out.length - 1];
  if (!outLast || outLast[0] !== last[0] || outLast[1] !== last[1]) out.push(last);
  return out;
}

function pathFor(geom, zone, maxPoints) {
  const pts = geom.map((g) => project(g.lat, g.lon, zone));
  return simplify(pts, maxPoints);
}

async function fetchZone(zone) {
  const bb = bboxFor(zone);
  const bbox = `${bb.south},${bb.west},${bb.north},${bb.east}`;
  const query = `[out:json][timeout:120];
(
  way["highway"](${bbox});
  way["building"](${bbox});
  way["natural"="water"](${bbox});
  way["waterway"="riverbank"](${bbox});
  way["leisure"="park"](${bbox});
  way["landuse"~"^(reservoir|forest|grass|meadow|garden)$"](${bbox});
);
out geom;`;

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            accept: '*/*',
            'user-agent': 'Lithopolis/0.1 (geo-tile builder; contact: misterplusev)',
          },
          body: `data=${encodeURIComponent(query)}`,
        });
        if (!res.ok) {
          lastError = new Error(`${endpoint} -> ${res.status}`);
          continue;
        }
        const data = await res.json();
        return data.elements || [];
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }
    await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
  }
  throw new Error(`Overpass failed for ${zone.id}: ${lastError?.message || 'unknown'}`);
}

function buildTile(zone, elements) {
  const roads = [];
  const buildings = [];
  const water = [];
  const parks = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const track = (p) => {
    for (const [x, y] of p) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  };

  for (const el of elements) {
    if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
    const tags = el.tags || {};
    const highway = tags.highway;
    if (highway && ROAD_CLASSES.has(highway)) {
      const p = pathFor(el.geometry, zone, 110);
      if (p.length >= 2) { roads.push({ k: highway, p }); track(p); }
      continue;
    }
    if (tags.building) {
      const p = pathFor(el.geometry, zone, 36);
      if (p.length >= 3) {
        const height = tags.height ? parseFloat(tags.height) : tags['building:levels'] ? parseFloat(tags['building:levels']) * 3 : 12;
        buildings.push({ h: Number.isFinite(height) ? Math.round(height) : 12, p });
        track(p);
      }
      continue;
    }
    const isWater = tags.natural === 'water' || tags.waterway === 'riverbank' || tags.landuse === 'reservoir';
    if (isWater) {
      const p = pathFor(el.geometry, zone, 70);
      if (p.length >= 3) {
        water.push({ k: tags.natural === 'water' ? 'water' : tags.waterway === 'riverbank' ? 'riverbank' : 'reservoir', p });
        track(p);
      }
      continue;
    }
    const parkKind = tags.leisure === 'park' ? 'park' : tags.landuse;
    if (parkKind && ['park', 'forest', 'grass', 'meadow', 'garden'].includes(parkKind)) {
      const p = pathFor(el.geometry, zone, 70);
      if (p.length >= 3) { parks.push({ k: parkKind, p }); track(p); }
    }
  }

  if (!Number.isFinite(minX)) { minX = -500; minY = -500; maxX = 500; maxY = 500; }
  return {
    zoneId: zone.id,
    zoneName: zone.name,
    version: TILE_VERSION,
    generatedAt: new Date().toISOString(),
    center: { lat: zone.lat, lon: zone.lon },
    bounds: { minX: Math.round(minX), minY: Math.round(minY), maxX: Math.round(maxX), maxY: Math.round(maxY) },
    stats: { roads: roads.length, buildings: buildings.length, water: water.length, parks: parks.length },
    roads,
    buildings,
    water,
    parks,
  };
}

async function upload(tile) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) throw new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID required for --upload');
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${D1_DB_ID}/query`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      sql: `INSERT INTO geo_tiles (zone_id, version, data, updated_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(zone_id) DO UPDATE SET version = excluded.version, data = excluded.data, updated_at = excluded.updated_at`,
      params: [tile.zoneId, tile.version, JSON.stringify(tile), new Date().toISOString()],
    }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(`D1 upsert failed for ${tile.zoneId}: ${JSON.stringify(json.errors)}`);
}

async function main() {
  const args = process.argv.slice(2);
  const shouldUpload = args.includes('--upload');
  const zoneArg = args.includes('--zone') ? args[args.indexOf('--zone') + 1] : null;
  const zones = zoneArg ? ZONES.filter((z) => z.id === zoneArg) : ZONES;
  if (zones.length === 0) throw new Error(`Unknown zone ${zoneArg}`);

  const outDir = join(__dirname, 'out');
  mkdirSync(outDir, { recursive: true });

  for (const zone of zones) {
    process.stdout.write(`Building ${zone.id}… `);
    const elements = await fetchZone(zone);
    const tile = buildTile(zone, elements);
    const file = join(outDir, `${zone.id}.json`);
    writeFileSync(file, JSON.stringify(tile));
    process.stdout.write(`${tile.stats.roads}r ${tile.stats.buildings}b ${tile.stats.water}w ${tile.stats.parks}p (${(JSON.stringify(tile).length / 1024).toFixed(0)} KB)\n`);
    if (shouldUpload) {
      await upload(tile);
      process.stdout.write(`  uploaded ${zone.id}\n`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  process.stdout.write('done\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

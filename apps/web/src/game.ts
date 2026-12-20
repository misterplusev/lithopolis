import { isAmbientOn, toggleAmbient } from './audio';

interface PlayerInfo {
  id: number;
  username: string;
  zoneId: string;
  credits: number;
  energy: number;
  energyMax: number;
  lots: number;
  items: number;
  scans: number;
  createdAt: string;
}

interface Lot {
  id: number;
  spawnId: string;
  class: string;
  name: string;
  units: number;
  stats: Record<string, number>;
  acquiredAt: string;
}

interface Item {
  id: number;
  schematicId: string;
  name: string;
  kind: string;
  quality: number;
  stats: Record<string, number>;
  conditionMax: number;
  conditionCurrent: number;
  provenance: unknown;
  createdAt: string;
}

interface Scan {
  spawnId: string;
  concentration: number;
  expiresAt: string;
}

interface SchematicSlot {
  slot: number;
  class: string;
  share: number;
  statWeights: Record<string, number>;
}

interface Schematic {
  id: string;
  name: string;
  kind: string;
  description: string;
  slots: SchematicSlot[];
  baseQuality: number;
  difficulty: number;
  unlockedTier: number;
}

interface SurveySpawn {
  spawnId: string;
  name: string;
  class: string;
  qualityTier: number;
  composite: number;
  stats: Record<string, number>;
  poolUnits: number;
  remainingUnits: number;
  expiresAt: string;
  concentration: number;
  peakX: number;
  peakY: number;
  scanExpiresAt: string;
}

interface GeoTile {
  zoneId: string;
  zoneName: string;
  center: { lat: number; lon: number };
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  roads: { k: string; p: [number, number][] }[];
  buildings: { h: number; p: [number, number][] }[];
  water: { k: string; p: [number, number][] }[];
  parks: { k: string; p: [number, number][] }[];
}

const ZONE_NAMES: Record<string, string> = {
  'downtown-core': 'Downtown & Pike Place',
  'south-lake-union': 'South Lake Union',
  'university-district': 'University District',
  'elliot-bay': 'Elliott Bay Waterfront',
  'georgetown-sodo': 'Georgetown & SODO',
  'fremont-ballard': 'Fremont & Ballard',
};

const ROAD_COLORS: Record<string, string> = {
  motorway: '#d98b4a',
  trunk: '#d98b4a',
  primary: '#e8e2d4',
  secondary: '#b9b6aa',
  tertiary: '#8f978f',
  unclassified: '#6f766f',
  residential: '#565d56',
};

const CLASS_COLORS: Record<string, string> = {
  ore: '#d98b4a',
  crystal: '#59c7e8',
  liquid: '#6f93ff',
  gas: '#b58cff',
  biomass: '#7bc96f',
};

const state = {
  me: null as PlayerInfo | null,
  lots: [] as Lot[],
  items: [] as Item[],
  scans: [] as Scan[],
  schematics: [] as Schematic[],
  tile: null as GeoTile | null,
  surveySpawns: [] as SurveySpawn[],
  currentZone: 'downtown-core',
  selectedSchematic: null as Schematic | null,
  slotLots: [] as (number | null)[],
  experimentPoints: 0,
  busy: false,
};

function $(sel: string): HTMLElement | null {
  return document.querySelector(sel);
}

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    ...init,
  });
  const data = (await response.json().catch(() => null)) as T | null;
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'message' in data
        ? String((data as { message: unknown }).message)
        : response.statusText;
    throw new Error(message || `HTTP ${response.status}`);
  }
  if (!data) throw new Error('Empty response');
  return data;
}

function status(message: string, kind: 'ok' | 'err' = 'ok'): void {
  const el = $('#game-status');
  if (!el) return;
  el.textContent = message;
  el.className = `game-status ${kind}`;
}

async function refreshMe(): Promise<void> {
  try {
    const res = await api<{ ok: boolean; player: PlayerInfo }>('/api/v1/auth/me');
    state.me = res.player;
  } catch {
    state.me = null;
  }
  render();
}

async function loadInventory(): Promise<void> {
  const res = await api<{ lots: Lot[]; items: Item[]; scans: Scan[] }>('/api/v1/inventory');
  state.lots = res.lots;
  state.items = res.items;
  state.scans = res.scans;
}

async function loadSchematics(): Promise<void> {
  const res = await api<{ schematics: Schematic[] }>('/api/v1/schematics');
  state.schematics = res.schematics;
  if (!state.selectedSchematic && res.schematics.length) {
    selectSchematic(res.schematics[0] as Schematic);
  }
}

async function loadGeo(zoneId: string): Promise<void> {
  state.currentZone = zoneId;
  state.surveySpawns = [];
  state.tile = await api<GeoTile>(`/api/v1/geo/${zoneId}`);
  drawMap();
}

function drawMap(): void {
  const canvas = $('#game-canvas') as HTMLCanvasElement | null;
  const tile = state.tile;
  if (!canvas || !tile) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);
  const width = rect.width;
  const height = rect.height;

  const { minX, minY, maxX, maxY } = tile.bounds;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const padding = 16;
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  const sx = (x: number) => offsetX + (x - minX) * scale;
  const sy = (y: number) => offsetY + (maxY - y) * scale;

  ctx.fillStyle = '#0a0f0f';
  ctx.fillRect(0, 0, width, height);

  const drawPolys = (items: { p: [number, number][] }[], fill: string, stroke?: string) => {
    for (const item of items) {
      ctx.beginPath();
      item.p.forEach(([x, y], i) => {
        const px = sx(x);
        const py = sy(y);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
    }
  };

  drawPolys(tile.water, 'rgba(63, 120, 183, 0.5)', 'rgba(111, 147, 255, 0.35)');
  drawPolys(tile.parks, 'rgba(123, 201, 111, 0.28)', 'rgba(123, 201, 111, 0.3)');

  for (const b of tile.buildings) {
    const shade = Math.min(0.5, 0.12 + b.h / 60);
    ctx.beginPath();
    b.p.forEach(([x, y], i) => {
      const px = sx(x);
      const py = sy(y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = `rgba(232, 226, 212, ${shade})`;
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 226, 212, 0.12)';
    ctx.lineWidth = 0.4;
    ctx.stroke();
  }

  for (const road of tile.roads) {
    ctx.beginPath();
    road.p.forEach(([x, y], i) => {
      const px = sx(x);
      const py = sy(y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = ROAD_COLORS[road.k] ?? '#565d56';
    ctx.lineWidth = road.k === 'primary' || road.k === 'secondary' ? 1.6 : 0.9;
    ctx.globalAlpha = 0.8;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Resource hotspots from the latest survey
  for (const spawn of state.surveySpawns) {
    const x = minX + (spawn.peakX / 63) * spanX;
    const y = minY + (spawn.peakY / 63) * spanY;
    const px = sx(x);
    const py = sy(y);
    const radius = 4 + (spawn.concentration / 1000) * 9;
    const color = CLASS_COLORS[spawn.class] ?? '#d98b4a';
    const gradient = ctx.createRadialGradient(px, py, 0, px, py, radius * 2.2);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(px, py, radius * 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function selectSchematic(schematic: Schematic): void {
  state.selectedSchematic = schematic;
  state.slotLots = schematic.slots.map(() => null);
  state.experimentPoints = 0;
  renderCraft();
}

function statBars(stats: Record<string, number>): string {
  return Object.entries(stats)
    .filter(([, v]) => v > 0)
    .slice(0, 4)
    .map(([k, v]) => `<span class="mini-stat">${esc(k)} <b>${v}</b></span>`)
    .join('');
}

function renderAuth(): void {
  const root = $('#game-root');
  if (!root) return;
  root.innerHTML = `
    <div class="game-auth">
      <div class="auth-tabs">
        <button class="auth-tab active" data-auth-tab="login" type="button">Sign in</button>
        <button class="auth-tab" data-auth-tab="register" type="button">Create account</button>
      </div>
      <form id="auth-form" class="auth-form">
        <input name="username" autocomplete="username" placeholder="Handle" minlength="3" maxlength="24" required />
        <input name="password" type="password" autocomplete="current-password" placeholder="Password (8+ chars)" minlength="8" required />
        <button type="submit" id="auth-submit">Sign in</button>
      </form>
      <p class="game-note">New accounts get 250 credits, full energy, a Field Scanner and a Hand Harvester. No email needed.</p>
      <p class="game-status" id="game-status" role="status"></p>
    </div>`;

  let mode: 'login' | 'register' = 'login';
  const tabs = root.querySelectorAll<HTMLButtonElement>('[data-auth-tab]');
  const submit = root.querySelector<HTMLButtonElement>('#auth-submit');
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      mode = (tab.dataset.authTab as 'login' | 'register') ?? 'login';
      for (const other of tabs) other.classList.toggle('active', other === tab);
      if (submit) submit.textContent = mode === 'login' ? 'Sign in' : 'Create account';
    });
  }
  const form = root.querySelector<HTMLFormElement>('#auth-form');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const username = String(formData.get('username') ?? '').trim();
    const password = String(formData.get('password') ?? '');
    status(mode === 'login' ? 'Signing in…' : 'Creating account…');
    try {
      await api(`/api/v1/auth/${mode}`, { method: 'POST', body: JSON.stringify({ username, password }) });
      await refreshMe();
      await loadSchematics();
      await loadInventory();
      await loadGeo(state.currentZone);
      status('');
    } catch (err) {
      status(err instanceof Error ? err.message : 'Could not sign in', 'err');
    }
  });
}

function renderHud(): void {
  const me = state.me;
  if (!me) return;
  const hud = $('#game-hud');
  if (!hud) return;
  hud.innerHTML = `
    <div class="hud-left">
      <span class="hud-user">${esc(me.username)}</span>
      <span class="hud-stat">⚡ <b>${me.energy}</b>/${me.energyMax}</span>
      <span class="hud-stat">◈ <b>${me.credits}</b> credits</span>
      <span class="hud-stat">▦ ${esc(ZONE_NAMES[me.zoneId] ?? me.zoneId)}</span>
    </div>
    <div class="hud-right">
      <button class="btn small" id="audio-btn" type="button">${isAmbientOn() ? '♪ Ambient on' : '♪ Ambient off'}</button>
      <button class="btn small" id="logout-btn" type="button">Sign out</button>
    </div>`;
  hud.querySelector('#logout-btn')?.addEventListener('click', async () => {
    await api('/api/v1/auth/logout', { method: 'POST' });
    state.me = null;
    render();
  });
  hud.querySelector('#audio-btn')?.addEventListener('click', async (event) => {
    const on = await toggleAmbient();
    const button = event.currentTarget as HTMLButtonElement;
    button.textContent = on ? '♪ Ambient on' : '♪ Ambient off';
  });
}

function renderMap(): void {
  const panel = $('#tab-map');
  if (!panel) return;
  const zoneOptions = Object.entries(ZONE_NAMES)
    .map(([id, name]) => `<option value="${id}" ${id === state.currentZone ? 'selected' : ''}>${esc(name)}</option>`)
    .join('');
  panel.innerHTML = `
    <div class="map-controls">
      <label class="sort-label">District
        <select id="zone-select">${zoneOptions}</select>
      </label>
      <button class="btn small primary" id="survey-btn" type="button">Survey here (5⚡)</button>
    </div>
    <div class="map-wrap"><canvas id="game-canvas"></canvas></div>
    <div class="survey-results" id="survey-results"></div>`;

  panel.querySelector<HTMLSelectElement>('#zone-select')?.addEventListener('change', async (event) => {
    const zoneId = (event.target as HTMLSelectElement).value;
    try {
      if (state.me && zoneId !== state.me.zoneId) {
        await api('/api/v1/player/move', { method: 'POST', body: JSON.stringify({ zoneId }) });
        await refreshMe();
      }
      await loadGeo(zoneId);
      status(`Moved to ${ZONE_NAMES[zoneId] ?? zoneId}.`);
    } catch (err) {
      status(err instanceof Error ? err.message : 'Move failed', 'err');
    }
  });

  panel.querySelector('#survey-btn')?.addEventListener('click', async () => {
    try {
      const res = await api<{ spawns: SurveySpawn[]; energy: number }>('/api/v1/survey', {
        method: 'POST',
        body: JSON.stringify({ zoneId: state.currentZone }),
      });
      state.surveySpawns = res.spawns;
      await refreshMe();
      drawMap();
      renderSurveyResults();
      status(res.spawns.length ? `Survey complete — ${res.spawns.length} live signals.` : 'Survey complete — no live signals here.');
    } catch (err) {
      status(err instanceof Error ? err.message : 'Survey failed', 'err');
    }
  });

  drawMap();
  renderSurveyResults();
}

function renderSurveyResults(): void {
  const el = $('#survey-results');
  if (!el) return;
  if (state.surveySpawns.length === 0) {
    el.innerHTML = '<p class="game-note">No survey data yet. Hit “Survey here” to reveal live spawns in this district.</p>';
    return;
  }
  el.innerHTML = state.surveySpawns
    .map(
      (spawn) => `
      <div class="survey-card" data-class="${esc(spawn.class)}">
        <div class="survey-head">
          <span class="class-pill" data-class="${esc(spawn.class)}">${esc(spawn.class)}</span>
          <b>${esc(spawn.name)}</b>
          <span class="survey-conc">conc ${spawn.concentration}</span>
        </div>
        <div class="mini-stats">${statBars(spawn.stats)}</div>
        <div class="survey-foot">
          <span>${spawn.remainingUnits} units left · T${spawn.qualityTier}</span>
          <button class="btn small harvest-btn" data-spawn="${esc(spawn.spawnId)}" type="button">Harvest (10⚡)</button>
        </div>
      </div>`,
    )
    .join('');
  el.querySelectorAll<HTMLButtonElement>('.harvest-btn').forEach((button) => {
    button.addEventListener('click', async () => {
      const spawnId = button.dataset.spawn;
      if (!spawnId) return;
      button.disabled = true;
      try {
        const res = await api<{ units: number }>('/api/v1/harvest', {
          method: 'POST',
          body: JSON.stringify({ spawnId }),
        });
        status(`Harvested ${res.units} units.`);
        await loadInventory();
        await refreshMe();
      } catch (err) {
        status(err instanceof Error ? err.message : 'Harvest failed', 'err');
      } finally {
        button.disabled = false;
      }
    });
  });
}

function renderInventory(): void {
  const panel = $('#tab-inventory');
  if (!panel) return;
  const lots = state.lots.length
    ? state.lots
        .map(
          (lot) => `
        <div class="inv-card" data-class="${esc(lot.class)}">
          <div class="inv-head"><span class="class-pill" data-class="${esc(lot.class)}">${esc(lot.class)}</span><b>${esc(lot.name)}</b><span>${lot.units}u</span></div>
          <div class="mini-stats">${statBars(lot.stats)}</div>
          <div class="inv-sub">${esc(lot.spawnId)}</div>
        </div>`,
        )
        .join('')
    : '<p class="game-note">No resource lots yet. Survey and harvest first.</p>';
  const items = state.items.length
    ? state.items
        .map(
          (item) => `
        <div class="inv-card item">
          <div class="inv-head"><span class="kind-pill">${esc(item.kind)}</span><b>${esc(item.name)}</b><span>q ${(item.quality * 100).toFixed(0)}</span></div>
          <div class="mini-stats">${statBars(item.stats)}</div>
          <div class="inv-sub">condition ${item.conditionCurrent}/${item.conditionMax}</div>
        </div>`,
        )
        .join('')
    : '<p class="game-note">No crafted items yet. Build something at the forge.</p>';
  panel.innerHTML = `
    <h3 class="inv-title">Resource lots</h3>
    <div class="inv-grid">${lots}</div>
    <h3 class="inv-title">Items & tools</h3>
    <div class="inv-grid">${items}</div>`;
}

function renderCraft(): void {
  const panel = $('#tab-craft');
  if (!panel) return;
  const schematicList = state.schematics
    .map(
      (s) => `
      <button class="schematic-btn ${state.selectedSchematic?.id === s.id ? 'active' : ''}" data-schematic="${esc(s.id)}" type="button">
        <b>${esc(s.name)}</b><span>${esc(s.kind)} · diff ${s.difficulty}</span>
      </button>`,
    )
    .join('');
  const schematic = state.selectedSchematic;
  let slotHtml = '<p class="game-note">Pick a schematic.</p>';
  if (schematic) {
    slotHtml = schematic.slots
      .map((slot, index) => {
        const options = state.lots
          .map((lot) => `<option value="${lot.id}" ${state.slotLots[index] === lot.id ? 'selected' : ''}>${esc(lot.name)} (${lot.units}u, ${esc(lot.class)})</option>`)
          .join('');
        return `
        <div class="craft-slot">
          <label>Slot ${slot.slot + 1} · ${esc(slot.class)} · ${(slot.share * 100).toFixed(0)}%
            <select data-slot="${index}"><option value="">— choose lot —</option>${options}</select>
          </label>
        </div>`;
      })
      .join('');
  }
  panel.innerHTML = `
    <div class="craft-layout">
      <div class="schematic-list">${schematicList}</div>
      <div class="craft-form">
        ${schematic ? `<p class="game-note">${esc(schematic.description)}</p>` : ''}
        ${slotHtml}
        <label class="craft-exp">Experimentation <input type="range" id="exp-range" min="0" max="20" value="${state.experimentPoints}" /> <b id="exp-value">${state.experimentPoints}</b></label>
        <button class="btn small primary" id="craft-btn" type="button">Craft (8⚡)</button>
        <div id="craft-result"></div>
      </div>
    </div>`;

  panel.querySelectorAll<HTMLButtonElement>('[data-schematic]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.schematic;
      const found = state.schematics.find((s) => s.id === id);
      if (found) selectSchematic(found);
    });
  });
  panel.querySelectorAll<HTMLSelectElement>('[data-slot]').forEach((select) => {
    select.addEventListener('change', () => {
      const index = Number(select.dataset.slot);
      const value = select.value ? Number(select.value) : null;
      if (Number.isInteger(index) && index >= 0) state.slotLots[index] = value;
    });
  });
  const expRange = panel.querySelector<HTMLInputElement>('#exp-range');
  const expValue = panel.querySelector<HTMLElement>('#exp-value');
  expRange?.addEventListener('input', () => {
    state.experimentPoints = Number(expRange.value);
    if (expValue) expValue.textContent = String(state.experimentPoints);
  });
  panel.querySelector('#craft-btn')?.addEventListener('click', async () => {
    const schematic = state.selectedSchematic;
    if (!schematic) return;
    const slots = schematic.slots.map((slot, index) => ({ slot: slot.slot, lotId: state.slotLots[index] }));
    if (slots.some((s) => !s.lotId)) {
      status('Fill every material slot.', 'err');
      return;
    }
    try {
      const res = await api<{ shattered: boolean; quality: number; item?: Item }>('/api/v1/craft', {
        method: 'POST',
        body: JSON.stringify({
          schematicId: schematic.id,
          slots,
          experimentPoints: state.experimentPoints,
        }),
      });
      const result = $('#craft-result');
      if (result) {
        result.innerHTML = res.shattered
          ? `<p class="game-status err">Shattered! The experiment went wrong and the materials are gone.</p>`
          : `<p class="game-status">Crafted ${esc(res.item?.name ?? schematic.name)} at quality ${(res.quality * 100).toFixed(1)}.</p>`;
      }
      await loadInventory();
      await refreshMe();
    } catch (err) {
      status(err instanceof Error ? err.message : 'Craft failed', 'err');
    }
  });
}

function renderGame(): void {
  const root = $('#game-root');
  if (!root || !state.me) return;
  root.innerHTML = `
    <div class="game-shell">
      <div id="game-hud" class="game-hud"></div>
      <div class="game-tabs">
        <button class="game-tab active" data-tab="map" type="button">Map</button>
        <button class="game-tab" data-tab="inventory" type="button">Inventory</button>
        <button class="game-tab" data-tab="craft" type="button">Forge</button>
      </div>
      <div class="game-tab-panels">
        <div class="game-tab-panel" id="tab-map"></div>
        <div class="game-tab-panel hidden" id="tab-inventory"></div>
        <div class="game-tab-panel hidden" id="tab-craft"></div>
      </div>
      <p class="game-status" id="game-status" role="status"></p>
    </div>`;
  renderHud();
  renderMap();
  renderInventory();
  renderCraft();
  root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      const tab = button.dataset.tab;
      root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.classList.toggle('active', b === button));
      root.querySelectorAll<HTMLElement>('.game-tab-panel').forEach((panel) => {
        panel.classList.toggle('hidden', panel.id !== `tab-${tab}`);
      });
      if (tab === 'map') drawMap();
    });
  });
}

function render(): void {
  if (state.me) renderGame();
  else renderAuth();
}

export async function initGame(): Promise<void> {
  const section = $('#play');
  if (!section) return;
  await refreshMe();
  if (state.me) {
    await Promise.all([loadSchematics(), loadInventory()]);
    await loadGeo(state.currentZone);
    render();
  }
  window.addEventListener('resize', () => {
    if (state.tile && state.me) drawMap();
  });
}

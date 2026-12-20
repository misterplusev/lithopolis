import './styles.css';
import { initGame } from './game';

interface Planet {
  zoneId: string;
  zoneName: string;
  zoneKind: string;
  lat: number;
  lon: number;
  peakX: number;
  peakY: number;
  peakConc: number;
}

interface Resource {
  id: string;
  epochDay: string;
  class: string;
  classLabel: string;
  name: string;
  qualityTier: number;
  composite: number;
  stats: Record<string, number>;
  lifespanDays: number;
  bornAt: string;
  expiresAt: string;
  poolUnits: number;
  extractedUnits: number;
  remainingUnits: number;
  state: string;
  planets: Planet[];
}

interface EpochResponse {
  ok: boolean;
  now: string;
  today: string;
  worldSeed: string;
  city: { name: string; region: string; country: string; lat: number; lon: number; gridSize: number };
  zones: number;
  activeSpawns: number;
  remainingUnits: number;
  todaySpawnCount: number;
  nextWaveAt: string;
}

interface ResourcesResponse {
  ok: boolean;
  epochDay: string;
  asOf: string;
  count: number;
  resources: Resource[];
}

const STAT_ORDER = ['purity', 'hardness', 'density', 'conductivity', 'thermal', 'corrosion', 'bond'];
const STAT_LABELS: Record<string, string> = {
  purity: 'Purity',
  hardness: 'Hardness',
  density: 'Density',
  conductivity: 'Conductivity',
  thermal: 'Thermal',
  corrosion: 'Corrosion',
  bond: 'Bond',
};

const state = {
  classFilter: 'all',
  sort: 'purity',
  nextWaveAt: null as number | null,
};

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

function daysLeft(expiresAt: string): string {
  const ms = Date.parse(expiresAt) - Date.now();
  if (ms <= 0) return 'expired';
  const days = ms / 86_400_000;
  if (days >= 1) return `${Math.floor(days)}d ${Math.floor((days % 1) * 24)}h left`;
  const hours = ms / 3_600_000;
  if (hours >= 1) return `${Math.floor(hours)}h left`;
  return `${Math.max(1, Math.floor(ms / 60_000))}m left`;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const data = (await response.json().catch(() => null)) as T | null;
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'message' in data ? String((data as { message: unknown }).message) : response.statusText;
    throw new Error(message || `HTTP ${response.status}`);
  }
  if (!data) throw new Error('Empty response');
  return data;
}

function renderEpoch(epoch: EpochResponse): void {
  byId('stat-active').textContent = formatNumber(epoch.activeSpawns);
  byId('stat-today').textContent = formatNumber(epoch.todaySpawnCount);
  byId('stat-remaining').textContent = formatNumber(epoch.remainingUnits);
  byId('stat-epoch').textContent = epoch.today;
  byId('tracker-active-badge').textContent = `${formatNumber(epoch.activeSpawns)} active`;
  state.nextWaveAt = Date.parse(epoch.nextWaveAt);
  tickCountdown();
}

function tickCountdown(): void {
  const el = byId('stat-countdown');
  if (state.nextWaveAt === null) return;
  const remaining = Math.max(0, state.nextWaveAt - Date.now());
  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  el.textContent = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function renderResourceCard(resource: Resource): string {
  const stats = STAT_ORDER.map((key) => {
    const value = resource.stats[key] ?? 0;
    return `
      <div class="stat-row">
        <span class="stat-label">${STAT_LABELS[key] ?? key}</span>
        <span class="stat-track"><span class="stat-fill" style="width:${Math.min(100, Math.max(0, value / 10))}%"></span></span>
        <span class="stat-value">${value}</span>
      </div>`;
  }).join('');

  const tierPips = Array.from({ length: 5 }, (_, i) => `<span class="pip${i < resource.qualityTier ? ' on' : ''}"></span>`).join('');
  const zones = resource.planets
    .map(
      (planet) =>
        `<span class="zone-tag" title="Peak ${planet.peakConc} · grid ${planet.peakX},${planet.peakY}">${esc(planet.zoneName)}</span>`,
    )
    .join('');

  return `
    <article class="resource-card" data-class="${esc(resource.class)}">
      <header class="rc-head">
        <span class="class-pill" data-class="${esc(resource.class)}">${esc(resource.classLabel)}</span>
        <span class="tier" title="Quality tier ${resource.qualityTier}">${tierPips}</span>
      </header>
      <h3 class="rc-name">${esc(resource.name)}</h3>
      <p class="rc-id">${esc(resource.id)} · T${resource.qualityTier} · composite ${resource.composite}</p>
      <div class="rc-stats">${stats}</div>
      <footer class="rc-foot">
        <div class="rc-pool">
          <span class="mono-label">POOL</span>
          <b>${formatNumber(resource.remainingUnits)}</b>
          <span class="muted">/ ${formatNumber(resource.poolUnits)} units</span>
        </div>
        <div class="rc-expiry" title="Expires ${esc(resource.expiresAt)}">${daysLeft(resource.expiresAt)}</div>
      </footer>
      <div class="rc-zones">${zones}</div>
    </article>`;
}

async function loadResources(): Promise<void> {
  const status = byId('tracker-status');
  const grid = byId('resource-grid');
  status.textContent = 'Scanning the city…';
  status.classList.remove('error');

  const params = new URLSearchParams({ limit: '48', sort: state.sort });
  if (state.classFilter !== 'all') params.set('class', state.classFilter);

  try {
    const data = await fetchJson<ResourcesResponse>(`/api/v1/resources?${params.toString()}`);
    if (data.resources.length === 0) {
      grid.innerHTML = '';
      status.textContent = 'No live spawns match that filter right now. The next wave drops at 00:05 UTC.';
      return;
    }
    status.textContent = `${formatNumber(data.count)} live spawns shown · wave ${data.epochDay} · stats 40–1000`;
    grid.innerHTML = data.resources.map(renderResourceCard).join('');
  } catch (err) {
    status.textContent = `Could not load the tracker: ${err instanceof Error ? err.message : 'unknown error'}`;
    status.classList.add('error');
    grid.innerHTML = '';
  }
}

function bindFilters(): void {
  const chips = document.querySelectorAll<HTMLButtonElement>('[data-filter-class]');
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      const cls = chip.dataset.filterClass ?? 'all';
      state.classFilter = cls;
      for (const other of chips) other.classList.toggle('active', other === chip);
      void loadResources();
    });
  }
  const sort = byId<HTMLSelectElement>('tracker-sort');
  sort.addEventListener('change', () => {
    state.sort = sort.value;
    void loadResources();
  });
}

function bindWaitlistForms(): void {
  const forms = document.querySelectorAll<HTMLFormElement>('[data-waitlist-form]');
  for (const form of forms) {
    const status = form.parentElement?.querySelector<HTMLElement>('[data-waitlist-status]') ?? null;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const formData = new FormData(form);
      const handle = String(formData.get('handle') ?? '').trim();
      const contact = String(formData.get('contact') ?? '').trim();
      const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');

      if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(handle)) {
        if (status) {
          status.textContent = 'Handle needs 2–32 characters: letters, numbers, _ . -';
          status.classList.add('error');
        }
        return;
      }

      if (button) {
        button.disabled = true;
        button.dataset.label = button.textContent ?? 'Join';
        button.textContent = 'Joining…';
      }
      if (status) {
        status.textContent = '';
        status.classList.remove('error');
      }

      try {
        const result = await fetchJson<{ ok: boolean; already: boolean; position: number; waitlistCount: number }>(
          '/api/v1/waitlist',
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ handle, contact: contact || undefined, source: 'web' }),
          },
        );
        if (status) {
          status.textContent = result.already
            ? `You're already on the list as ${handle}.`
            : `You're in, ${handle}. Entry #${result.position} of ${result.waitlistCount}.`;
          status.classList.remove('error');
        }
        form.reset();
        updateWaitlistCount(result.waitlistCount);
      } catch (err) {
        if (status) {
          status.textContent = err instanceof Error ? err.message : 'Could not join right now.';
          status.classList.add('error');
        }
      } finally {
        if (button) {
          button.disabled = false;
          button.textContent = button.dataset.label ?? 'Request access';
        }
      }
    });
  }
}

function updateWaitlistCount(count: number): void {
  const inline = document.getElementById('waitlist-count-inline');
  if (inline) inline.textContent = count > 0 ? `${formatNumber(count)} already in line.` : '';
}

async function loadWaitlistCount(): Promise<void> {
  try {
    const data = await fetchJson<{ count: number }>('/api/v1/waitlist/count');
    updateWaitlistCount(data.count);
  } catch {
    // non-critical
  }
}

async function boot(): Promise<void> {
  bindFilters();
  bindWaitlistForms();
  window.setInterval(tickCountdown, 1000);
  void loadWaitlistCount();

  try {
    const epoch = await fetchJson<EpochResponse>('/api/v1/world/epoch');
    renderEpoch(epoch);
  } catch {
    byId('stat-active').textContent = 'offline';
  }
  await loadResources();
  await initGame();
}

void boot();

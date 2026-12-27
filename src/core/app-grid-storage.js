// src/core/app-grid-storage.js
// Shared persistence helpers for custom app state.

const APP_GRID_STORAGE_KEYS = new Set(['appOrder', 'customApps', 'appFolders', 'hiddenDefaultApps', 'gridLayout']);
const GRID_LAYOUT_KEY = 'gridLayout';
const GRID_LAYOUT_VERSION = 1;
const GRID_COLUMNS = 12;

// Widgets that live on the grid as tiles (issue #1856). They are not in
// appOrder; a tile exists only while the widget is enabled.
function readPomodoroEnabled() {
  try {
    const parsed = JSON.parse(localStorage.getItem('pomodoro') || 'null');
    return Boolean(parsed) && parsed.enabled === true;
  } catch (error) {
    return false;
  }
}

const GRID_WIDGET_TILES = {
  'weather-widget': { w: 3, h: 2, isEnabled: () => localStorage.getItem('weatherEnabled') === 'true' },
  'pomodoro-widget': { w: 3, h: 2, isEnabled: readPomodoroEnabled },
  'notes-widget': { w: 6, h: 3, isEnabled: () => localStorage.getItem('notesEnabled') !== 'false' },
  'todo-widget': { w: 6, h: 4, isEnabled: () => localStorage.getItem('todoEnabled') !== 'false' }
};

// The standalone Todo app was retired in #1856; its id is dropped from stored
// appOrder and hiddenDefaultApps the next time those lists are read.
const RETIRED_APP_IDS = ['todo-app'];
const isRetiredAppId = id => RETIRED_APP_IDS.includes(id);

const APP_GRID_SAVE_ERROR_FALLBACK = 'Failed to save app changes. Your last action was not saved.';
function getAppGridSaveErrorMessage() {
  if (!window.i18n || typeof window.i18n.t !== 'function') {
    return APP_GRID_SAVE_ERROR_FALLBACK;
  }

  const message = window.i18n.t('appGridSaveError');
  return message && message !== 'appGridSaveError' ? message : APP_GRID_SAVE_ERROR_FALLBACK;
}

function showAppGridSaveError() {
  const message = getAppGridSaveErrorMessage();
  if (typeof window.notifyToast === 'function') {
    window.notifyToast(message, 'error', 'app-grid-storage', { duration: 3000 });
    return;
  }

  console.warn('[app-grid-storage] Save error suppressed (notifyToast unavailable):', message);
}

// Async half of #1238: chrome.storage can reject hiddenDefaultApps and
// customApps through runtime.lastError after setItem already returned true,
// so the success path has already patched the grid tile and the Settings > Apps
// checkbox optimistically. The bridge dispatches storageBridgeWriteError
// before rolling its cache back — wait a macrotask for that rollback, then
// repaint from the restored store so grid and storage agree without a reload.
// The shared toast in this listener stays the single appGridSaveError owner
// for these keys, so the resync pass only repaints.
const APP_GRID_RESYNC_KEYS = new Set(['hiddenDefaultApps', 'customApps']);
// Set only while the recovery repaint below runs: loadCustomApps() persists
// its URL migration during the read, so a rejected migration write would
// dispatch storageBridgeWriteError again and loop repaint → migration →
// failure for as long as the rejection lasts. The recovery read still
// normalizes URLs for rendering; the write happens on the next read outside
// recovery (page load or user action).
let recoveryRepaintInProgress = false;

window.addEventListener('storageBridgeWriteError', (event) => {
  if (!event.detail || !APP_GRID_STORAGE_KEYS.has(event.detail.key)) return;
  showAppGridSaveError();
  if (!APP_GRID_RESYNC_KEYS.has(event.detail.key)) return;
  setTimeout(() => {
    recoveryRepaintInProgress = true;
    try {
      if (typeof window.renderDefaultAppVisibilityList === 'function') {
        window.renderDefaultAppVisibilityList();
      }
      if (typeof window.renderAllApps === 'function') {
        window.renderAllApps();
      }
    } finally {
      recoveryRepaintInProgress = false;
    }
  });
});

function readJsonArray(key, fallbackValue, warningLabel, fallbackLabel) {
  try {
    const raw = typeof window.observeStorageItem === 'function'
      ? window.observeStorageItem(key)
      : localStorage.getItem(key);
    if (!raw) return fallbackValue;

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn(`Invalid ${warningLabel} data in localStorage: expected array, resetting to ${fallbackLabel}`);
      return fallbackValue;
    }

    return parsed;
  } catch (error) {
    console.warn(`Failed to parse ${warningLabel} from localStorage, resetting to ${fallbackLabel}:`, error);
    return fallbackValue;
  }
}

function writeJson(key, value) {
  try {
    const result = localStorage.setItem(key, JSON.stringify(value));
    return result !== false;
  } catch (error) {
    console.warn(`Failed to save ${key} to localStorage:`, error);
    showAppGridSaveError();
    return false;
  }
}

// Relies on utils.js being loaded first (bootstrap.js guarantees this).
function isCustomAppUrlNormalizerAvailable() {
  return typeof window.normalizeCustomAppUrl === 'function';
}

// Returns null for both invalid URLs and an unavailable normalizer; callers
// that must not mistake the latter for the former check availability first.
function normalizeCustomAppUrlLocal(url) {
  if (!isCustomAppUrlNormalizerAvailable()) return null;
  return window.normalizeCustomAppUrl(url);
}

window.__normalizeAppUrlForCheck = function (trimmed) {
  if (!trimmed || trimmed.startsWith('/')) return trimmed;
  return normalizeCustomAppUrlLocal(trimmed) || trimmed;
};

/**
 * Migrates persisted custom app URLs in place and reports whether storage changed.
 * @param {Array<unknown>} apps Persisted custom app records.
 * @returns {boolean} True when one or more records were normalized or sanitized.
 */
function migrateCustomAppUrls(apps) {
  // Without utils.js every URL would look invalid and be replaced with '#'
  // and persisted, so leave stored records untouched until the helper loads.
  if (!isCustomAppUrlNormalizerAvailable()) return false;

  let mutated = false;
  for (const app of apps) {
    if (!app || typeof app !== 'object' || !Object.prototype.hasOwnProperty.call(app, 'url')) continue;

    const originalUrl = app.url;
    if (typeof originalUrl !== 'string') {
      // Keep the app record but replace invalid URL values with a harmless no-op
      // so stale appOrder/folder references remain valid.
      app.url = '#';
      mutated = true;
      continue;
    }

    const normalizedUrl = normalizeCustomAppUrlLocal(originalUrl);
    if (normalizedUrl === null) {
      // Keep the app record but replace attacker-controlled destinations with a
      // harmless no-op so stale appOrder/folder references remain valid.
      app.url = '#';
      mutated = true;
      continue;
    }

    if (normalizedUrl !== originalUrl) {
      app.url = normalizedUrl;
      mutated = true;
    }
  }
  return mutated;
}

function readStoredGridTiles() {
  try {
    const raw = typeof window.observeStorageItem === 'function'
      ? window.observeStorageItem(GRID_LAYOUT_KEY)
      : localStorage.getItem(GRID_LAYOUT_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== GRID_LAYOUT_VERSION || !Array.isArray(parsed.tiles)) return [];
    return parsed.tiles.filter(tile => tile && typeof tile.id === 'string' &&
      Number.isInteger(tile.w) && tile.w >= 1 && tile.w <= 6 &&
      Number.isInteger(tile.h) && tile.h >= 1 && tile.h <= 6);
  } catch (error) {
    console.warn('Failed to parse gridLayout from localStorage, rebuilding from appOrder:', error);
    return [];
  }
}

function writeGridTiles(tiles) {
  return writeJson(GRID_LAYOUT_KEY, { version: GRID_LAYOUT_VERSION, tiles });
}

const clampTileSize = value => Math.min(6, Math.max(1, value));

function tilesOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function collectTileEntries(order, { folderIds, folderedAppIds, hiddenIds, previousById }) {
  const seen = new Set();
  const entries = [];
  for (const id of order) {
    const isFolder = folderIds.has(id);
    const excluded = !isFolder && (folderedAppIds.has(id) || hiddenIds.has(id));
    if (typeof id !== 'string' || seen.has(id) || excluded) continue;
    seen.add(id);
    const previous = previousById.get(id);
    entries.push({
      id,
      kind: isFolder ? 'folder' : 'app',
      w: clampTileSize(previous ? previous.w : 1),
      h: clampTileSize(previous ? previous.h : 1),
      previous
    });
  }
  return entries;
}

function getStoredCandidate({ previous, w, h }) {
  if (!previous || !Number.isInteger(previous.col) || !Number.isInteger(previous.row)) return null;
  const candidate = { x: previous.col, y: previous.row, w, h };
  const fits = candidate.x >= 0 && candidate.y >= 0 && candidate.x + w <= GRID_COLUMNS;
  return fits ? candidate : null;
}

function placeStoredTiles(entries, slots, placed) {
  for (const entry of entries) {
    const candidate = getStoredCandidate(entry);
    if (!candidate || placed.some(tile => tilesOverlap(candidate, tile))) continue;
    slots.set(entry.id, candidate);
    placed.push(candidate);
  }
}

function findFirstFitSlot(w, h, placed) {
  for (let row = 0; ; row++) {
    for (let col = 0; col + w <= GRID_COLUMNS; col++) {
      const candidate = { x: col, y: row, w, h };
      if (!placed.some(tile => tilesOverlap(candidate, tile))) return candidate;
    }
  }
}

// Rebuilds tiles from the flat appOrder. Folders become folder tiles; apps that
// live inside a folder and hidden defaults never become top-level tiles. Sizes
// and, when keepPositions is set, stored cells are carried over by id from
// previousTiles; stored cells that still fit are kept first, and every other
// tile is first-fit placed in appOrder sequence.
function collectWidgetEntries(previousById) {
  return Object.entries(GRID_WIDGET_TILES)
    .filter(([, widget]) => widget.isEnabled())
    .map(([id, widget]) => {
      const previous = previousById.get(id);
      return {
        id,
        kind: 'widget',
        w: clampTileSize(previous ? previous.w : widget.w),
        h: clampTileSize(previous ? previous.h : widget.h),
        previous
      };
    });
}

function deriveGridTiles(order, folders, hiddenDefaults, previousTiles, keepPositions) {
  const previousById = new Map(previousTiles.map(tile => [tile.id, tile]));
  const entries = [
    ...collectTileEntries(order, {
      folderIds: new Set(folders.map(folder => folder.id)),
      folderedAppIds: new Set(folders.flatMap(folder => Array.isArray(folder.apps) ? folder.apps : [])),
      hiddenIds: new Set(hiddenDefaults),
      previousById
    }),
    ...collectWidgetEntries(previousById)
  ];
  const slots = new Map();
  const placed = [];
  if (keepPositions) placeStoredTiles(entries, slots, placed);

  for (const entry of entries) {
    if (slots.has(entry.id)) continue;
    const slot = findFirstFitSlot(entry.w, entry.h, placed);
    slots.set(entry.id, slot);
    placed.push(slot);
  }

  return entries.map(({ id, kind }) => {
    const { x, y, w, h } = slots.get(id);
    return { id, kind, col: x, row: y, w, h };
  });
}

function buildGridTiles(order, keepPositions = true) {
  const folders = AppGridStorage.loadFolders().filter(folder => folder && typeof folder === 'object');
  return deriveGridTiles(
    Array.isArray(order) ? order : [],
    folders,
    AppGridStorage.loadHiddenDefaultApps(),
    readStoredGridTiles(),
    keepPositions
  );
}

const AppGridStorage = {
  gridWidgetIds: Object.keys(GRID_WIDGET_TILES),

  loadOrder() {
    const order = readJsonArray('appOrder', null, 'appOrder', 'null');
    if (!Array.isArray(order) || !order.some(isRetiredAppId)) return order;
    const cleaned = order.filter(id => !isRetiredAppId(id));
    writeJson('appOrder', cleaned);
    return cleaned;
  },

  saveOrder(order) {
    const saved = writeJson('appOrder', order);
    if (saved && Array.isArray(order)) writeGridTiles(buildGridTiles(order));
    return saved;
  },

  // Migration path: appOrder stays the write path for now, so gridLayout is
  // rebuilt from it whenever it has drifted (first load, or a backup import).
  loadGridLayout() {
    const order = this.loadOrder();
    if (!Array.isArray(order)) return [];

    const tiles = buildGridTiles(order);
    if (JSON.stringify(readStoredGridTiles()) !== JSON.stringify(tiles)) {
      writeGridTiles(tiles);
    }
    return tiles;
  },

  saveGridLayout(tiles) {
    return writeGridTiles(tiles);
  },

  // Reorder paths change appOrder on purpose, so stored cells are discarded and
  // every tile is re-flowed first-fit in the new order. Sizes are kept.
  reflowGridLayout() {
    const order = this.loadOrder();
    if (!Array.isArray(order)) return false;
    return writeGridTiles(buildGridTiles(order, false));
  },

  loadCustomApps() {
    const apps = readJsonArray('customApps', [], 'customApps', '[]');
    const migrated = migrateCustomAppUrls(apps);
    if (migrated && !recoveryRepaintInProgress) {
      writeJson('customApps', apps);
    }
    return apps;
  },

  /**
   * Validates and normalizes custom app URLs before persisting app state.
   * @param {unknown} apps Custom app records to persist.
   * @returns {boolean} Whether the value was successfully written.
   */
  saveCustomApps(apps) {
    if (Array.isArray(apps)) {
      for (const app of apps) {
        if (!app || typeof app !== 'object' || !Object.prototype.hasOwnProperty.call(app, 'url')) continue;
        if (typeof app.url !== 'string') return false;
        const normalizedUrl = normalizeCustomAppUrlLocal(app.url);
        if (normalizedUrl === null) return false;
        app.url = normalizedUrl;
      }
    }
    return writeJson('customApps', apps);
  },

  loadFolders() {
    return readJsonArray('appFolders', [], 'appFolders', '[]');
  },

  saveFolders(folders) {
    return writeJson('appFolders', folders);
  },

  loadHiddenDefaultApps() {
    const hidden = readJsonArray('hiddenDefaultApps', [], 'hiddenDefaultApps', '[]');
    if (!hidden.some(isRetiredAppId)) return hidden;
    const cleaned = hidden.filter(id => !isRetiredAppId(id));
    writeJson('hiddenDefaultApps', cleaned);
    return cleaned;
  },

  saveHiddenDefaultApps(ids) {
    return writeJson('hiddenDefaultApps', ids);
  }
};

window.AppGridStorage = AppGridStorage;

// src/ui/app-manager.js - App grid management, drag and drop

(function () {
  'use strict';

// Helper functions
const escapeHtml = window.escapeHtml;
const getAppOrder = () => window.AppGridState.getOrder();
const saveAppOrder = order => window.AppGridState.saveOrder(order);

// Load custom apps from localStorage
function loadCustomApps() {
  return window.AppGridState.getCustomApps();
}

// Default apps
const defaultApps = [
  { id: 'ai-app', nameKey: 'ai', url: '#', icon: 'images/icons/ai.svg', className: 'default-app', isInternal: true },
  { id: 'weather-app', nameKey: 'weather', url: '#', icon: 'images/icons/weather.svg', className: 'default-app', isInternal: true },
  { id: 'games-app', nameKey: 'games', url: '#', icon: 'images/icons/games.svg', className: 'default-app', isInternal: true },
  { id: 'todo-app', nameKey: 'todoApp', url: '#', icon: 'images/icons/todo.svg', className: 'default-app', isInternal: true },
  { id: 'feedback-app', nameKey: 'feedback', url: 'https://github.com/404-PF/New-Tab/issues/new', icon: 'images/icons/feedback.svg', className: 'default-app' },
  { id: 'settings-app', nameKey: 'settings', url: '#', icon: 'images/icons/settings.svg', className: 'default-app' },
];
window.defaultApps = Object.freeze(defaultApps);

// Get all apps data
const getAllAppData = () => {
  const hiddenIds = new Set(window.AppGridState.getHiddenDefaultApps());
  const visibleDefaults = defaultApps.filter(app => !hiddenIds.has(app.id));
  const customApps = loadCustomApps().map(app => ({ ...app, className: 'custom-app' }));
  return [...visibleDefaults, ...customApps];
};
window.getAllAppData = getAllAppData;

const HANDLED_APP_HANDLER_IDS = new Set(['settings-app', 'ai-app', 'weather-app', 'games-app', 'todo-app']);

function getGridElements() {
  return {
    appGrid: document.getElementById('app-grid'),
    addApp: document.getElementById('new-app')
  };
}

function isGridChild(element, appGrid) {
  return !!element && !!appGrid && element.parentNode === appGrid;
}

function invalidateDragIconCache() {
  if (window.DnD && window.DnD.invalidateIconCache) {
    window.DnD.invalidateIconCache();
  }
}

// Positional app shortcuts (Alt+1..9) own the on-tile badge; re-sync after
// in-place grid mutations so slots shift correctly (issue #1061).
function refreshShortcutBadges() {
  if (window.Shortcuts && typeof window.Shortcuts.refreshAppShortcutBadges === 'function') {
    window.Shortcuts.refreshAppShortcutBadges();
  }
}

// Storage records win so className / cachedIcon stay canonical.
function resolveAppRecord(appOrId) {
  const id = typeof appOrId === 'string' ? appOrId : appOrId && appOrId.id;
  if (!id) return null;
  const stored = getAllAppData().find(app => app.id === id);
  if (stored) return stored;
  if (typeof appOrId === 'object') {
    return { ...appOrId, className: appOrId.className || 'custom-app' };
  }
  return null;
}

function getInsertionReference(appGrid, addApp, id) {
  const order = getAppOrder();
  if (Array.isArray(order)) {
    const index = order.indexOf(id);
    if (index !== -1) {
      for (let i = index + 1; i < order.length; i++) {
        const next = document.getElementById(order[i]);
        if (isGridChild(next, appGrid)) return next;
      }
    }
  }
  return addApp;
}

/** Builds one validated app icon anchor (shared by rebuild and mutators). */
function createAppIconElement(app) {
  const a = document.createElement('a');
  window.applyAppLinkAttributes(a, app.url, window.readDefaultOnFlag('openAppsInNewTab'));
  a.className = 'app-icon ' + app.className;
  a.id = app.id;
  a.draggable = true;
  // Get translated name (shared resolver keeps sort order in lockstep)
  const displayName = window.AppGridState.getAppDisplayName(app);
  const shortcutCombo = window.Shortcuts && typeof window.Shortcuts.getAppShortcutForId === 'function'
    ? window.Shortcuts.getAppShortcutForId(app.id)
    : null;
  const labeledTitle = shortcutCombo ? displayName + ' (' + shortcutCombo + ')' : displayName;
  a.title = labeledTitle;
  a.setAttribute('aria-label', labeledTitle);
  const safeIconUrl = window.getAppIconSrc(app);
  const badgeHtml = shortcutCombo ? `<span class="app-shortcut-badge">${escapeHtml(shortcutCombo)}</span>` : '';
  const iconHtml = `<div class="icon"><img src="${window.escapeHtml(safeIconUrl)}" alt="${window.escapeHtml(displayName)}" data-app-icon>${badgeHtml}</div>`;
  a.innerHTML = iconHtml + `<span class="app-name">${escapeHtml(displayName)}</span>`;
  return a;
}

const APP_GRID_COLUMNS = 12;

/**
 * Returns the first free cell in row-major order after every tile, so the
 * add button never backfills a gap left by a wider tile.
 */
function getTrailingGridCell(tiles) {
  const occupied = new Set();
  let start = 0;
  tiles.forEach(tile => {
    for (let r = tile.row; r < tile.row + tile.h; r++) {
      for (let c = tile.col; c < tile.col + tile.w; c++) occupied.add(r * APP_GRID_COLUMNS + c);
    }
    start = Math.max(start, (tile.row + tile.h - 1) * APP_GRID_COLUMNS + tile.col + tile.w);
  });
  let index = start;
  while (occupied.has(index)) index++;
  return { row: Math.floor(index / APP_GRID_COLUMNS), col: index % APP_GRID_COLUMNS };
}

function getResizeHandleLabel() {
  const label = window.i18n && typeof window.i18n.t === 'function' ? window.i18n.t('resizeTile') : '';
  return label && label !== 'resizeTile' ? label : 'Resize tile (Shift+Arrow keys)';
}

/**
 * Places each grid child on the 12-column grid from gridLayout. Each tile also
 * gets a bottom-right resize handle. Widget tiles are mounted into the grid,
 * hidden while they have no tile, and switch to their compact layout by box size.
 */
function applyGridPlacement() {
  const { appGrid } = getGridElements();
  if (!appGrid || !window.AppGridStorage) return;
  const tiles = window.AppGridStorage.loadGridLayout();
  const tilesById = new Map(tiles.map(tile => [tile.id, tile]));
  const trailing = getTrailingGridCell(tiles);
  mountGridWidgets(appGrid, tilesById);
  Array.from(appGrid.children).forEach(child => {
    if (child.classList.contains('drag-placeholder')) return;
    if (child.id === 'new-app') {
      child.style.gridColumn = `${trailing.col + 1} / span 1`;
      child.style.gridRow = `${trailing.row + 1} / span 1`;
      return;
    }
    const tile = tilesById.get(child.id);
    child.style.gridColumn = tile ? `${tile.col + 1} / span ${tile.w}` : '';
    child.style.gridRow = tile ? `${tile.row + 1} / span ${tile.h}` : '';
    if (child.classList.contains('grid-widget')) {
      const hasContent = Array.from(child.children).some(el => !el.classList.contains('app-resize-handle'));
      child.style.display = tile && hasContent ? '' : 'none';
      if (tile) compactObserver?.observe(child);
    }
    if (tile && !child.querySelector('.app-resize-handle')) {
      const handle = document.createElement('span');
      handle.className = 'app-resize-handle';
      handle.setAttribute('role', 'img');
      handle.setAttribute('aria-label', getResizeHandleLabel());
      child.appendChild(handle);
    }
  });
}

const compactObserver = typeof ResizeObserver === 'function'
  ? new ResizeObserver(entries => {
    entries.forEach(entry => {
      const { width, height } = entry.contentRect;
      entry.target.classList.toggle('is-compact', window.GridLayout.isCompactBox(width, height));
    });
  })
  : null;

// Widgets stay on the page outside #app-grid until they have a tile, so a
// disabled widget never adds a child to the grid; renderAllApps keeps them.
function mountGridWidgets(appGrid, tilesById) {
  window.AppGridStorage.gridWidgetIds.forEach(id => {
    const el = document.getElementById(id);
    if (!el || !tilesById.has(id)) return;
    if (el.parentNode !== appGrid) appGrid.appendChild(el);
    el.classList.add('grid-widget');
    // Grip-only tiles move from their grip, so note drags and text selection inside them are not tile moves.
    el.draggable = !el.hasAttribute('data-grid-grip');
    el.tabIndex = 0;
  });
}

// Keeps appOrder in reading order for the tiles that moved, so Alt+1..9 slots
// and later rebuilds follow what is on screen. Non-grid ids keep their slots.
function syncAppOrderToGrid(tiles) {
  const order = window.AppGridStorage.loadOrder();
  if (!Array.isArray(order)) return true;
  const sorted = tiles
    .filter(tile => tile.kind !== 'widget')
    .sort((a, b) => a.row - b.row || a.col - b.col)
    .map(tile => tile.id);
  const gridIds = new Set(sorted);
  let next = 0;
  return saveAppOrder(order.map(id => (gridIds.has(id) ? sorted[next++] : id))) !== false;
}

/**
 * Moves and/or resizes one tile. Tiles it overlaps are pushed down, the layout
 * and appOrder are saved, and the grid is re-placed. Returns false when the tile
 * is unknown or the layout is unavailable.
 */
function setGridTileRect(id, rect) {
  if (!window.AppGridStorage || !window.GridLayout) return false;
  const tiles = window.AppGridStorage.loadGridLayout();
  const current = tiles.find(tile => tile.id === id);
  if (!current) return false;

  const pick = (value, fallback) => (Number.isInteger(value) ? value : fallback);
  const incoming = {
    id,
    x: pick(rect.col, current.col),
    y: pick(rect.row, current.row),
    w: pick(rect.w, current.w),
    h: pick(rect.h, current.h)
  };
  const kindById = new Map(tiles.map(tile => [tile.id, tile.kind]));
  const placed = window.GridLayout.placeTile(
    tiles.map(tile => ({ id: tile.id, x: tile.col, y: tile.row, w: tile.w, h: tile.h })),
    incoming
  );
  const next = placed.map(tile => ({
    id: tile.id,
    kind: kindById.get(tile.id) || 'app',
    col: tile.x,
    row: tile.y,
    w: tile.w,
    h: tile.h
  }));

  // A rejected write leaves storage unchanged, so re-place the grid from it
  // to drop any preview the caller already painted.
  if (!window.AppGridStorage.saveGridLayout(next)) {
    applyGridPlacement();
    return false;
  }
  if (!syncAppOrderToGrid(next)) {
    window.AppGridStorage.saveGridLayout(tiles);
    applyGridPlacement();
    return false;
  }
  applyGridPlacement();
  refreshShortcutBadges();
  return true;
}

function setGridTileSize(id, w, h) {
  return setGridTileRect(id, { w, h });
}

/** Adds one icon to the grid without touching siblings; takes a record or id. */
function addAppIcon(appOrId) {
  const { appGrid, addApp } = getGridElements();
  const record = resolveAppRecord(appOrId);
  if (!appGrid || !addApp || !record) return null;

  const existing = document.getElementById(record.id);
  if (existing) return isGridChild(existing, appGrid) ? existing : null;

  const folders = window.AppGridState.getFolders();
  const inFolder = Array.isArray(folders)
    && folders.some(folder => Array.isArray(folder.apps) && folder.apps.includes(record.id));
  if (inFolder) return null;

  const icon = createAppIconElement(record);
  appGrid.insertBefore(icon, getInsertionReference(appGrid, addApp, record.id));
  applyGridPlacement();

  if (HANDLED_APP_HANDLER_IDS.has(record.id)) {
    attachSettingsAppHandler();
  }
  if (record.id === 'games-app' && typeof window.applyGamesEnabled === 'function') {
    window.applyGamesEnabled();
  }
  invalidateDragIconCache();
  refreshShortcutBadges();
  return icon;
}

/** Removes one icon from the grid. */
function removeAppIcon(id) {
  const { appGrid } = getGridElements();
  const element = document.getElementById(id);
  if (!appGrid || !isGridChild(element, appGrid)) return false;
  appGrid.removeChild(element);
  applyGridPlacement();
  invalidateDragIconCache();
  refreshShortcutBadges();
  return true;
}

/** Updates one icon's visible name in place. */
function renameAppIcon(id, newName) {
  if (typeof newName !== 'string') return false;
  const element = document.getElementById(id);
  if (!element) return false;
  const nameElement = element.querySelector('.app-name');
  if (nameElement) nameElement.textContent = newName;
  element.title = newName;
  // Re-apply the positional shortcut suffix if this slot has one.
  refreshShortcutBadges();
  return true;
}

/** Swaps one icon's thumbnail in place. */
function updateAppIcon(id, iconUrl) {
  const element = document.getElementById(id);
  if (!element) return false;
  const image = element.querySelector('.icon img');
  if (!image) return false;
  const safeIconUrl = window.validateIconUrl ? window.validateIconUrl(iconUrl) : iconUrl;
  image.setAttribute('src', safeIconUrl || '');
  invalidateDragIconCache();
  return true;
}

/** Re-points one icon's link target in place (after a URL edit). */
function updateAppLink(id, url) {
  const element = document.getElementById(id);
  if (!element) return false;
  window.applyAppLinkAttributes(element, url, window.readDefaultOnFlag('openAppsInNewTab'));
  invalidateDragIconCache();
  return true;
}

/** Re-positions existing icons to match the persisted order; recreates none. */
function syncAppGridOrder() {
  const { appGrid, addApp } = getGridElements();
  const order = getAppOrder();
  if (!appGrid || !addApp || !Array.isArray(order)) return false;

  const nodes = order.map(id => {
    const element = document.getElementById(id);
    return isGridChild(element, appGrid) ? element : null;
  });

  let reference = addApp;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const element = nodes[i];
    if (!element) continue;
    if (element.nextSibling !== reference) {
      appGrid.insertBefore(element, reference);
    }
    reference = element;
  }
  applyGridPlacement();
  invalidateDragIconCache();
  // Reordering shifts Alt+1..9 slots, so badges must follow the new order.
  refreshShortcutBadges();
  return true;
}

/**
 * Repairs a corrupted app order without rebuilding it from scratch.
 * @param {Array<string>} order - Stored order (may be invalid)
 * @param {Set<string>} expectedOrderIds - IDs that must appear exactly once
 * @param {Array<Object>} dedupedApps - Apps with unique IDs
 * @param {Array<Object>} folders - Folder records
 * @param {Array<Object>} defaultApps - Built-in app definitions
 * @returns {Array<string>} Repaired order
 */
function repairAppOrder(order, expectedOrderIds, dedupedApps, folders, defaultApps) {
  // Order of repair matters: keep valid user entries, prepend missing
  // defaults, then append missing custom apps, then missing folders.
  const seen = new Set();
  const repaired = [];
  (Array.isArray(order) ? order : []).forEach(id => {
    if (expectedOrderIds.has(id) && !seen.has(id)) {
      repaired.push(id);
      seen.add(id);
    }
  });
  const missingDefaults = defaultApps
    .filter(app => expectedOrderIds.has(app.id) && !seen.has(app.id))
    .map(app => app.id);
  if (missingDefaults.length) {
    repaired.unshift(...missingDefaults);
    missingDefaults.forEach(id => seen.add(id));
  }
  dedupedApps.forEach(app => {
    if (expectedOrderIds.has(app.id) && !seen.has(app.id)) {
      repaired.push(app.id);
      seen.add(app.id);
    }
  });
  folders.forEach(f => {
    if (expectedOrderIds.has(f.id) && !seen.has(f.id)) {
      repaired.push(f.id);
      seen.add(f.id);
    }
  });
  return repaired;
}

/**
 * Appends one order entry (folder or app) to the fragment. Folder entries are
 * deferred until AppFolders is ready.
 * @param {string} appId
 * @param {Object<string, Object>} folderMap
 * @param {Object<string, Object>} appMap
 * @param {DocumentFragment} fragment
 * @returns {void}
 */
function renderOrderEntry(appId, folderMap, appMap, fragment) {
  if (folderMap[appId]) {
    if (!window.AppFolders) {
      console.warn('AppFolders not initialized, deferring folder render for:', appId);
      if (window.__appGridState.phase === 'idle') {
        window.__appGridState.setPhase('deferred');
        document.addEventListener('appFoldersReady', function onReady() {
          document.removeEventListener('appFoldersReady', onReady);
          if (typeof window.renderAllApps === 'function') window.renderAllApps();
        }, { once: true });
      }
      return;
    }
    const folder = folderMap[appId];
    const folderEl = window.AppFolders.createFolderIconElement(folder);
    fragment.appendChild(folderEl);
    return;
  }
  const app = appMap[appId];
  if (!app) return;
  fragment.appendChild(createAppIconElement(app));
}

/**
 * Renders the app grid while validating every app URL at the DOM sink.
 * Invalid or bypassed app records fail closed to a harmless fragment URL.
 * @returns {void}
 */
function renderAllApps() {
  const { appGrid, addApp } = getGridElements();
  if (!appGrid || !addApp) {
    console.warn('renderAllApps: missing #app-grid or #new-app element');
    return;
  }
  // Remove all except New
  Array.from(appGrid.children).forEach(child => {
    if (child.id !== 'new-app' && !child.classList.contains('grid-widget')) appGrid.removeChild(child);
  });
  const fragment = document.createDocumentFragment();
  let order = getAppOrder();
  const allApps = getAllAppData();
  // Deduplicate by id so corrupted storage can't permanently invalidate the order
  const seenIds = new Set();
  const dedupedApps = allApps.filter(app => {
    if (seenIds.has(app.id)) return false;
    seenIds.add(app.id);
    return true;
  });
  const folders = window.AppGridState.getFolders();
  const folderIds = new Set(folders.map(f => f.id));
  const folderAppIds = new Set(folders.flatMap(f => f.apps || []));
  const expectedOrderIds = new Set();
  dedupedApps.forEach(app => { if (!folderAppIds.has(app.id)) expectedOrderIds.add(app.id); });
  folderIds.forEach(id => expectedOrderIds.add(id));
  const isValidOrder = Array.isArray(order)
    && order.length === expectedOrderIds.size
    && new Set(order).size === order.length
    && order.every(id => expectedOrderIds.has(id));
  if (!isValidOrder) {
    order = repairAppOrder(order, expectedOrderIds, dedupedApps, folders, defaultApps);
    saveAppOrder(order);
  }
  const folderMap = Object.fromEntries(folders.map(f => [f.id, f]));
  const appMap = Object.fromEntries(dedupedApps.map(app => [app.id, app]));
  order.forEach(appId => renderOrderEntry(appId, folderMap, appMap, fragment));

  // Batch the rebuild into a single insertion (one relayout, not one per icon).
  appGrid.insertBefore(fragment, addApp);
  applyGridPlacement();

  // Invalidate drag-drop icon cache after the grid is rebuilt
  invalidateDragIconCache();

  // Re-attach settings app click handler after render
  attachSettingsAppHandler();

  // Re-apply the open-in-new-tab preference after rebuilding links (also
  // re-syncs the Settings checkbox after an import changes the value).
  applyOpenNewTabSetting();

  // Re-apply the games-enabled preference after rebuilding the grid so a
  // disabled Games app stays hidden across re-renders (e.g. language change,
  // app/folder edits). settings.js loads after this module, so guard the call.
  if (typeof window.applyGamesEnabled === 'function') {
    window.applyGamesEnabled();
  }
  // Keep the Settings > Apps built-in visibility checkboxes in sync with
  // whatever hid or restored an app (context menu, import, etc.).
  renderDefaultAppVisibilityList();
  window.__appGridState.setPhase('rendered');
}

// Initial icon caching; render is deferred to app-folders init
async function cacheIconsAndRenderFallback() {
  if (window.iconCache && window.iconCache.cacheExistingAppIcons) {
    try {
      await window.iconCache.cacheExistingAppIcons();
    } catch (error) {
      console.warn('Failed to cache existing app icons:', error);
    }
  }
  // Fallback: render grid even if app-folders.js fails to load (network error,
  // CSP issue, uncaught exception). If AppFolders is absent, folders are
  // skipped and can be picked up later when app-folders.js dispatches
  // 'appFoldersReady'. Guard against double-render when app-folders.js
  // already called renderAllApps before DOMContentLoaded fires.
  if (window.__appGridState.phase !== 'rendered' && typeof window.renderAllApps === 'function') {
    window.renderAllApps();
  }
}

window.onDomReady(cacheIconsAndRenderFallback);

window.renderAllApps = renderAllApps;

// Folder modules call this after inserting or replacing their grid tiles.
window.applyGridPlacement = applyGridPlacement;
window.setGridTileRect = setGridTileRect;
window.setGridTileSize = setGridTileSize;
window.refreshShortcutBadges = refreshShortcutBadges;

// Item-scoped mutators (export for other modules, issue #934)
window.addAppIcon = addAppIcon;
window.removeAppIcon = removeAppIcon;
window.renameAppIcon = renameAppIcon;
window.updateAppIcon = updateAppIcon;
window.updateAppLink = updateAppLink;
window.syncAppGridOrder = syncAppGridOrder;
window.renderDefaultAppVisibilityList = renderDefaultAppVisibilityList;

// Settings > Apps apply helpers (export for toast.js resync, issue #1142)
window.applyOpenNewTabSetting = applyOpenNewTabSetting;
window.applyIconSize = applyIconSize;
window.applyCurvature = applyCurvature;

// Re-render when language changes
window.addEventListener('languageChanged', renderAllApps);

// Per-key tail of the last Settings > Apps write. A follow-up write waits for
// it to settle so its rollback target is always a settled value: issuing a
// second write while the first is in flight would capture the first write's
// optimistic value, and a cascade of rejections would then resync the control
// to that stale value (#1142 review).
const appGridWriteTails = new Map();

// Resolves once the bridge reports no pending write for key. Native
// localStorage settles synchronously, so without the bridge's settlement
// signal there is nothing left to wait for.
function settleAppGridWrite(key) {
  if (typeof localStorage.whenWriteSettled === 'function') {
    return localStorage.whenWriteSettled(key);
  }
  return Promise.resolve(true);
}

function armAppGridWriteTail(key, tail) {
  appGridWriteTails.set(key, tail);
  tail.then(function () {
    if (appGridWriteTails.get(key) === tail) {
      appGridWriteTails.delete(key);
    }
  });
}

// Writes the value serialized per key, then runs done(persisted). Both run
// synchronously when no write for the key is in flight; a follow-up write
// chains behind the in-flight one and runs only after it settles, so two
// rapid rejected changes can never roll back to each other's optimistic
// value (#1142 review).
function persistAppGridSetting(key, value, done) {
  const previous = appGridWriteTails.get(key);
  if (!previous) {
    const persisted = window.persistSetting(key, value);
    armAppGridWriteTail(key, settleAppGridWrite(key));
    done(persisted);
    return;
  }
  const next = previous.then(function () {
    const persisted = window.persistSetting(key, value);
    return settleAppGridWrite(key).then(function () {
      done(persisted);
    });
  }).catch(function (error) {
    console.warn('Failed to apply queued save for ' + key + ':', error);
  });
  armAppGridWriteTail(key, next);
}

// Shared removal for the Settings > Apps Reset action (#1142 review): the
// bridge's removeItem reports nothing, so prefer removeItemAsync (mirrors
// shortcuts.js) and resolve through a promise the per-key tail can chain on.
function removeAppGridSetting(key) {
  try {
    if (typeof localStorage.removeItemAsync === 'function') {
      return Promise.resolve(localStorage.removeItemAsync(key));
    }
    localStorage.removeItem(key);
    return Promise.resolve(true); // NOSONAR - native removeItem returns void and cannot report failure.
  } catch (error) {
    console.warn('Failed to remove ' + key + ':', error);
    return Promise.resolve(false);
  }
}

// The Reset action rides the same per-key tail as the selection writes
// (#1142 review): removing the key while a selection was still queued would
// let that queued write re-add the key afterwards and undo the reset. done
// runs once the removal settles, and the resulting promise becomes the new
// tail so a selection clicked right after Reset still waits for the key to
// be gone.
function resetAppGridSetting(key, done) {
  const remove = function () {
    return removeAppGridSetting(key).then(function (persisted) {
      done(persisted !== false);
    });
  };
  const previous = appGridWriteTails.get(key);
  const tail = (previous ? previous.then(remove) : remove()).catch(function (error) {
    console.warn('Failed to apply queued reset for ' + key + ':', error);
  });
  armAppGridWriteTail(key, tail);
}

// Shared failure feedback for a rejected Settings > Apps write (#1142).
function reportAppGridSaveError() {
  window.reportFeatureToggleSaveError();
}

// Load and apply open in new tab setting
function applyOpenNewTabSetting() {
  const openInNewTab = window.readDefaultOnFlag('openAppsInNewTab');
  const appLinks = document.querySelectorAll('.app-grid .app-icon');
  appLinks.forEach((link) => {
    if (link.getAttribute('href') === '#') return;
    window.applyAppLinkTarget(link, openInNewTab);
  });
  const openNewTabSetting = document.getElementById('open-new-tab-setting');
  if (openNewTabSetting) openNewTabSetting.checked = openInNewTab;
}
const openNewTabSetting = document.getElementById('open-new-tab-setting');
if (openNewTabSetting) {
  openNewTabSetting.addEventListener('change', function () {
    const checked = this.checked;
    persistAppGridSetting('openAppsInNewTab', checked, function (persisted) {
      // Re-apply either way: after a rejected write it restores the checkbox
      // to the rolled-back value instead of leaving it desynced (#1142).
      applyOpenNewTabSetting();
      if (!persisted) reportAppGridSaveError();
    });
  });
}

// Apply on load
applyOpenNewTabSetting();

window.addEventListener('themeChanged', applyOpenNewTabSetting);

// Load and apply icon size
const ICON_SIZE_OPTIONS = [48, 60, 72];

function loadIconSize() {
  const size = parseInt(localStorage.getItem('iconSize') || '60', 10);
  const normalizedSize = Number.isFinite(size) ? window.getClosestSizeOption(size, ICON_SIZE_OPTIONS) : 60;
  if (normalizedSize !== size) {
    localStorage.setItem('iconSize', normalizedSize);
  }
  return normalizedSize;
}
function applyIconSize() {
  const size = loadIconSize();
  document.documentElement.style.setProperty('--app-icon-size', size + 'px');
  applyCurvature();
  window.syncSizeChoiceButtons('icon', size, ICON_SIZE_OPTIONS);
}

function initIconSize() {
  const iconSizeGroup = document.querySelector('[data-size-group="icon"]');
  if (iconSizeGroup) {
    iconSizeGroup.addEventListener('click', function (event) {
      const button = event.target.closest('.size-choice-button');
      if (!button) return;
      const size = parseInt(button.dataset.size, 10);
      if (!Number.isFinite(size)) return;
      persistAppGridSetting('iconSize', size, function (persisted) {
        // Re-apply either way so a rejected write snaps the active button back.
        applyIconSize();
        if (!persisted) reportAppGridSaveError();
      });
    });
  }

  const iconSizeReset = document.getElementById('icon-size-reset');
  if (iconSizeReset) {
    iconSizeReset.addEventListener('click', function () {
      // Serialized through the per-key tail so a selection queued just before
      // Reset cannot re-add the key afterwards and undo it (#1142 review).
      resetAppGridSetting('iconSize', function (persisted) {
        // Re-apply either way so a rejected removal snaps the buttons back
        // to the restored value instead of leaving them desynced (#1142).
        applyIconSize();
        if (!persisted) reportAppGridSaveError();
      });
    });
  }

  applyIconSize();
}

// Map curvature values to percentage border-radius
const curvatureToPercentage = {
  '8': '25%',   // Minimal
  '15': '30%',  // Square
  '20': '35%',  // Rounded
  '50': '50%'   // Circle
};

// Load and apply app button curvature (now using percentage values)
function loadCurvature() {
  return localStorage.getItem('appsButtonCurvature') || '20';
}
function applyCurvature() {
  const baseRadius = loadCurvature();
  // Use the percentage value directly from the mapping
  const percentageRadius = curvatureToPercentage[baseRadius] || '35%';
  document.documentElement.style.setProperty('--icon-radius', percentageRadius);

  // Update radio button selection
  const curvatureRadios = document.querySelectorAll('input[name="curvature"]');
  curvatureRadios.forEach((radio) => {
    radio.checked = radio.value === baseRadius;
  });
}
const curvatureRadios = document.querySelectorAll('input[name="curvature"]');
curvatureRadios.forEach((radio) => {
  radio.addEventListener('change', function () {
    if (this.checked) {
      const value = this.value;
      persistAppGridSetting('appsButtonCurvature', value, function (persisted) {
        // Re-apply either way so a rejected write snaps the radios back.
        applyCurvature();
        if (!persisted) reportAppGridSaveError();
      });
    }
  });
});
applyCurvature();

window.onDomReady(initIconSize);

// Built-in app visibility (Settings > Apps). The checkboxes are generated
// from the hideable default apps so the list stays in lockstep with the
// frozen defaultApps definitions and their translated names.
function renderDefaultAppVisibilityList() {
  const container = document.getElementById('default-app-visibility-list');
  if (!container) return;

  container.textContent = '';
  defaultApps.forEach(app => {
    if (!window.AppGridState.canHideDefaultApp(app.id)) return;

    const label = document.createElement('label');
    label.className = 'default-app-visibility-option';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.dataset.appId = app.id;
    checkbox.checked = !window.AppGridState.isDefaultHidden(app.id);

    const name = document.createElement('span');
    name.textContent = window.AppGridState.getAppDisplayName(app);

    label.appendChild(checkbox);
    label.appendChild(name);
    container.appendChild(label);
  });
}

function initDefaultAppVisibilitySettings() {
  renderDefaultAppVisibilityList();
}

// Delegated at document level so it works no matter when the container is
// created (it is populated dynamically on every grid render).
// The toggle patches only the one tile: the checkbox already reflects the new
// state, so rebuilding the list here would only discard the caller's node.
document.addEventListener('change', function (event) {
  const target = event.target;
  if (target?.type !== 'checkbox' || !target.dataset.appId) return;
  if (!target.closest?.('#default-app-visibility-list')) return;
  const appId = target.dataset.appId;
  const hidden = !target.checked;
  const saved = window.AppGridState.setDefaultAppHidden(appId, hidden);
  if (saved !== true) {
    // Persistence failed: put the checkbox back in line with stored state
    // and leave the visible grid untouched.
    target.checked = !window.AppGridState.isDefaultHidden(appId);
    return;
  }
  if (hidden) {
    removeAppIcon(appId);
  } else {
    addAppIcon(appId);
  }
  // Foldered apps are skipped by the tile mutators, so their stacked preview
  // must be refreshed from the folder itself.
  if (window.AppFolders && typeof window.AppFolders.refreshFolderUI === 'function') {
    const folder = window.AppGridState.getFolderContainingApp(appId);
    if (folder) window.AppFolders.refreshFolderUI(folder.id);
  }
});

window.onDomReady(initDefaultAppVisibilitySettings);

// Launch a built-in internal app by id. Shared by the grid tiles and — via
// click delegation in app-folders.js — the folder popup tiles, whose
// popup- prefixed ids never match the grid bindings (issue #1010).
// Returns false for ids that are not internal apps so callers can fall
// through to normal link navigation.
function openInternalApp(appId, event) {
  if (!HANDLED_APP_HANDLER_IDS.has(appId)) return false;
  if (event && typeof event.preventDefault === 'function') event.preventDefault();

  if (appId === 'settings-app') {
    const settingsModal = document.getElementById('settings-modal');
    if (settingsModal) {
      settingsModal.classList.add('modal-open');
    }
    return true;
  }
  if (appId === 'ai-app') {
    if (window.AIService && window.AIService.open) {
      window.AIService.open();
    }
    return true;
  }
  if (appId === 'weather-app') {
    const isWeatherReady = function () {
      return !!(window.WeatherApp && window.WeatherApp.open);
    };
    const openWeather = function () {
      if (window.WeatherApp && window.WeatherApp.open) window.WeatherApp.open();
    };
    if (typeof window.openFeatureWhenReady === 'function') {
      window.openFeatureWhenReady('src/features/weather-app.js', isWeatherReady, openWeather, 'weather app');
    } else if (isWeatherReady()) {
      openWeather();
    } else if (window.loadFeatureScript) {
      window.loadFeatureScript('src/features/weather-app.js').then(openWeather, function (error) {
        console.error('Failed to load weather app:', error);
      });
    }
    return true;
  }
  if (appId === 'games-app') {
    if (window.GamesApp?.open) {
      window.GamesApp.open();
    }
    return true;
  }
  if (appId === 'todo-app') {
    if (window.TodoApp && window.TodoApp.open) {
      window.TodoApp.open();
    }
    return true;
  }
  return false;
}
window.openInternalApp = openInternalApp;

// Attach settings app click handler
function attachSettingsAppHandler() {
  HANDLED_APP_HANDLER_IDS.forEach((appId) => {
    const appEl = document.getElementById(appId);
    if (!appEl) return;
    // Remove existing listeners to avoid duplicates
    appEl.removeEventListener('click', appEl._clickHandler);
    appEl._clickHandler = function (e) {
      openInternalApp(appId, e);
    };
    appEl.addEventListener('click', appEl._clickHandler);
  });

  // Attach modal close handler (only once)
  const settingsModal = document.getElementById('settings-modal');
  if (settingsModal && !settingsModal._closeHandlerAttached) {
    settingsModal._closeHandlerAttached = true;
    settingsModal.addEventListener('click', function (e) {
      if (e.target === settingsModal) {
        settingsModal.classList.remove('modal-open');
        window.Shortcuts?.cancel?.();
        const opener = document.getElementById('settings-app');
        if (opener) opener.focus();
      }
    });
  }
}

// Initial attachment
attachSettingsAppHandler();

})();

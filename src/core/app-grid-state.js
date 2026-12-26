// src/core/app-grid-state.js
// Single source of truth for app-grid state.
// All modules that read or write appOrder / customApps must go through this
// object so that the rules for id/order translation live in one place.

const CANONICAL_URL_CACHE_LIMIT = 64;
const canonicalAppUrls = new Map();
let lastAppUrlCheck = null;

// Shared read-modify-write routine. `clone` copies the whole collection
// (per-collection, not per-item). `allowMissing` lets a first write start
// from an empty array when storage has no value yet.
const updateStored = (read, save, updater, { clone = null, allowMissing = false } = {}) => {
  if (!window.AppGridStorage || typeof updater !== 'function') {
    return null;
  }

  const current = read();
  if (!Array.isArray(current) && !allowMissing) {
    return null;
  }

  const base = Array.isArray(current) ? current : [];
  const next = updater(clone ? clone(base) : base);
  if (!Array.isArray(next)) {
    return null;
  }

  if (!save(next)) {
    return null;
  }
  return next;
};

const AppGridState = {
  // --- Raw storage access ---

  getOrder() {
    return window.AppGridStorage ? window.AppGridStorage.loadOrder() : null;
  },

  saveOrder(order) {
    return window.AppGridStorage ? window.AppGridStorage.saveOrder(order) : false;
  },

  getCustomApps() {
    return window.AppGridStorage ? window.AppGridStorage.loadCustomApps() : [];
  },

  saveCustomApps(apps) {
    return window.AppGridStorage ? window.AppGridStorage.saveCustomApps(apps) : false;
  },

  cloneAppRecord(app) {
    if (typeof structuredClone === 'function') {
      return structuredClone(app);
    }

    return JSON.parse(JSON.stringify(app));
  },

  updateCustomApps(updater) {
    return updateStored(
      () => this.getCustomApps(),
      apps => this.saveCustomApps(apps),
      updater,
      { clone: apps => apps.map(app => this.cloneAppRecord(app)) }
    );
  },

  // allowMissing is only for first-write flows, where appOrder has not been
  // created yet and the caller needs to append a new id safely.
  updateOrder(updater, { allowMissing = false } = {}) {
    return updateStored(
      () => this.getOrder(),
      order => this.saveOrder(order),
      updater,
      { clone: order => order.slice(), allowMissing }
    );
  },

  // Writes an owner collection, then appOrder. If the order write fails, the
  // owner is restored to previousOwner (and restoreOrder runs, if given).
  // A null applyOrder skips the order write. Returns true on success.
  commitWithOrder({ writeOwner, saveOwner, previousOwner, applyOrder, orderOptions, restoreOrder, onOwnerFailure }) {
    if (!writeOwner()) {
      if (onOwnerFailure) onOwnerFailure();
      return false;
    }
    if (!applyOrder) return true;
    if (this.updateOrder(applyOrder, orderOptions)) return true;

    saveOwner(previousOwner);
    if (restoreOrder) restoreOrder();
    return false;
  },

  // Returns a canonical form of the given URL for duplicate comparison:
  // strips www., lowercases the hostname, removes trailing slash.
  getCanonicalUrl(url) {
    if (canonicalAppUrls.has(url)) return canonicalAppUrls.get(url);

    let canonical = url;
    try {
      const urlObj = new URL(url);
      urlObj.hostname = urlObj.hostname.replace(/^www\./, '');
      if (urlObj.pathname.length > 1 && urlObj.pathname.endsWith('/')) {
        urlObj.pathname = urlObj.pathname.replace(/\/+$/, '');
      }
      if ((urlObj.protocol === 'http:' && urlObj.port === '80') ||
          (urlObj.protocol === 'https:' && urlObj.port === '443')) {
        urlObj.port = '';
      }
      canonical = urlObj.href;
    } catch {
      // Invalid URLs retain their original comparison value.
    }
    // Cached values derive purely from their keys, so clearing at the limit loses reuse, never correctness.
    if (canonicalAppUrls.size >= CANONICAL_URL_CACHE_LIMIT) {
      canonicalAppUrls.clear();
    }
    canonicalAppUrls.set(url, canonical);
    return canonical;
  },

  _normalizeForUrlCheck(trimmed) {
    if (typeof window.__normalizeAppUrlForCheck === 'function') {
      return window.__normalizeAppUrlForCheck(trimmed);
    }
    return trimmed;
  },

  // Returns true if an existing app (custom or default) has the same canonical URL.
  // excludeId skips one app so an in-place URL edit never conflicts with itself.
  hasAppWithUrl(url, excludeId) {
    if (!url || typeof url !== 'string') return false;

    const apps = this.getCustomApps();
    const defaults = window.defaultApps || [];
    // Exclude only the edited custom record; default-app URLs are always
    // checked, even when a custom app reuses a built-in's id.
    const urls = [
      ...apps.filter(app => app.id !== excludeId).map(app => app.url),
      ...defaults.map(app => app.url),
    ];
    // Derive freshness from URL values so imports and in-place edits are covered.
    const key = JSON.stringify([url, urls]);
    if (lastAppUrlCheck?.key === key) return lastAppUrlCheck.result;

    const trimmedInput = String(url).trim();
    const normalizedInput = this._normalizeForUrlCheck(trimmedInput);
    const canonicalInput = this.getCanonicalUrl(normalizedInput);
    const result = urls.some(url => {
      if (!url) return false;
      const trimmed = String(url).trim();
      const storedUrl = this._normalizeForUrlCheck(trimmed);
      return this.getCanonicalUrl(storedUrl) === canonicalInput;
    });
    lastAppUrlCheck = { key, result };
    return result;
  },

  // --- Id helpers ---

  // --- Higher-level operations ---

  isValidAppData(appData) {
    return !!appData &&
      typeof appData === 'object' &&
      typeof appData.id === 'string' &&
      appData.id.trim() !== '' &&
      typeof appData.url === 'string' &&
      appData.url.trim() !== '' &&
      typeof appData.name === 'string' &&
      appData.name.trim() !== '';
  },

  // Add a new custom app. appData must include valid id, url, and name fields.
  // Returns false if a duplicate URL already exists.
  addApp(appData) {
    if (!this.isValidAppData(appData)) return false;
    if (this.hasAppWithUrl(appData.url)) return false;

    return this.commitWithOrder({
      previousOwner: this.getCustomApps(),
      writeOwner: () => this.updateCustomApps((apps) => {
        apps.push(this.cloneAppRecord(appData));
        return apps;
      }),
      saveOwner: (apps) => this.saveCustomApps(apps),
      applyOrder: (order) => {
        order.push(appData.id);
        return order;
      },
      orderOptions: { allowMissing: true }
    });
  },

  // Rename a custom app identified by id.
  renameApp(id, newName) {
    const updatedApps = this.updateCustomApps((apps) => {
      const idx = apps.findIndex(app => app.id === id);
      if (idx === -1) return null;
      apps[idx].name = newName;
      return apps;
    });
    return !!updatedApps;
  },

  // Update the URL of a custom app identified by id, in place: keeps the
  // app's id, name, icon, grid order, and folder membership. Clears any
  // cached icon so the favicon for the new URL is fetched. Returns false
  // when the id is unknown, the URL is empty, or another app already uses
  // that URL.
  updateAppUrl(id, newUrl) {
    if (typeof newUrl !== 'string' || newUrl.trim() === '') return false;
    if (this.hasAppWithUrl(newUrl, id)) return false;

    const updatedApps = this.updateCustomApps((apps) => {
      const idx = apps.findIndex(app => app.id === id);
      if (idx === -1) return null;
      apps[idx].url = newUrl;
      delete apps[idx].cachedIcon;
      return apps;
    });
    return !!updatedApps;
  },

  // Update the thumbnail of a custom app identified by id.
  // Clears any previously cached icon so the new one is fetched.
  updateThumbnail(id, newIcon) {
    const updatedApps = this.updateCustomApps((apps) => {
      const idx = apps.findIndex(app => app.id === id);
      if (idx === -1) return null;
      apps[idx].icon = newIcon;
      delete apps[idx].cachedIcon;
      return apps;
    });
    return !!updatedApps;
  },

  // Delete a custom app identified by id and remove it from appOrder.
  deleteApp(id) {
    return this.commitWithOrder({
      previousOwner: this.getCustomApps(),
      writeOwner: () => this.updateCustomApps((apps) => {
        const idx = apps.findIndex(app => app.id === id);
        if (idx === -1) return null;
        apps.splice(idx, 1);
        return apps;
      }),
      saveOwner: (apps) => this.saveCustomApps(apps),
      applyOrder: (latestOrder) => latestOrder.filter(oid => oid !== id)
    });
  },

  // --- Default app visibility ---
  // Built-in apps are hidden, never deleted: the frozen window.defaultApps
  // definitions survive so updates, resets, and recovery keep working.

  // Only hideable built-ins count as hidden: a stored or imported list that
  // names Settings (or an unknown id) must never remove them.
  getHiddenDefaultApps() {
    const stored = window.AppGridStorage ? window.AppGridStorage.loadHiddenDefaultApps() : [];
    return stored.filter(id => this.canHideDefaultApp(id));
  },

  saveHiddenDefaultApps(ids) {
    return window.AppGridStorage ? window.AppGridStorage.saveHiddenDefaultApps(ids) : false;
  },

  updateHiddenDefaultApps(updater) {
    return updateStored(
      () => this.getHiddenDefaultApps(),
      ids => this.saveHiddenDefaultApps(ids),
      updater,
      { clone: ids => ids.slice() }
    );
  },

  isDefaultAppId(id) {
    return (window.defaultApps || []).some(app => app.id === id);
  },

  isDefaultHidden(id) {
    return this.getHiddenDefaultApps().includes(id);
  },

  // Settings is the guaranteed restore path for hidden apps, so it may never
  // be hidden through the generic mechanism. Every other built-in — Games
  // included — participates normally. Grid membership (hiddenDefaultApps)
  // and the games_enabled feature toggle are independent gates: hiding the
  // tile here does not flip games_enabled, and renderAllApps re-applies that
  // toggle after every rebuild so a restored tile never keeps a stale
  // inline display.
  canHideDefaultApp(id) {
    return this.isDefaultAppId(id) && id !== 'settings-app';
  },

  hideDefaultApp(id) {
    if (!this.canHideDefaultApp(id)) return false;
    if (this.isDefaultHidden(id)) return true;

    // A null order means the grid has not been persisted yet; the render
    // repair path builds the order from the visible defaults instead.
    const committed = this.commitWithOrder({
      previousOwner: this.getHiddenDefaultApps(),
      writeOwner: () => this.updateHiddenDefaultApps((hidden) => {
        if (!hidden.includes(id)) hidden.push(id);
        return hidden;
      }),
      saveOwner: (hidden) => this.saveHiddenDefaultApps(hidden),
      applyOrder: Array.isArray(this.getOrder()) ? (order) => order.filter(oid => oid !== id) : null
    });
    if (!committed) return false;

    // The Games hub launches from its grid tile, so an open modal must not
    // outlive the tile it was opened from.
    if (id === 'games-app' && window.GamesApp && typeof window.GamesApp.close === 'function') {
      window.GamesApp.close();
    }

    return true;
  },

  showDefaultApp(id) {
    if (!this.isDefaultAppId(id)) return false;

    const previousHidden = this.getHiddenDefaultApps();
    if (!previousHidden.includes(id)) return true;

    // A foldered app reappears inside its folder, not as a duplicate grid tile.
    const inFolder = this.getFolders().some(folder => Array.isArray(folder.apps) && folder.apps.includes(id));
    return this.commitWithOrder({
      previousOwner: previousHidden,
      writeOwner: () => this.updateHiddenDefaultApps((hidden) => hidden.filter(hid => hid !== id)),
      saveOwner: (hidden) => this.saveHiddenDefaultApps(hidden),
      applyOrder: !inFolder && Array.isArray(this.getOrder()) ? (order) => {
        if (!order.includes(id)) order.push(id);
        return order;
      } : null
    });
  },

  setDefaultAppHidden(id, hidden) {
    return hidden ? this.hideDefaultApp(id) : this.showDefaultApp(id);
  },

  // --- Folder operations ---

  generateFolderId() {
    return 'folder-' + window.generateUuidV4();
  },

  getFolders() {
    return window.AppGridStorage ? window.AppGridStorage.loadFolders() : [];
  },

  getFolderContainingApp(appId) {
    return this.getFolders().find(f => Array.isArray(f.apps) && f.apps.includes(appId)) || null;
  },

  saveFolders(folders) {
    return window.AppGridStorage ? window.AppGridStorage.saveFolders(folders) : false;
  },

  updateFolders(updater) {
    return updateStored(
      () => this.getFolders(),
      folders => this.saveFolders(folders),
      updater,
      { clone: folders => folders.map(f => this.cloneAppRecord(f)) }
    );
  },

  createFolder(name, appIds) {
    if (!name || typeof name !== 'string' || name.trim() === '') return null;

    const id = this.generateFolderId();
    const folder = { id, name: name.trim(), apps: Array.isArray(appIds) ? appIds : [] };

    const committed = this.commitWithOrder({
      previousOwner: this.getFolders(),
      writeOwner: () => this.updateFolders((folders) => {
        folders.push(this.cloneAppRecord(folder));
        return folders;
      }),
      saveOwner: (folders) => this.saveFolders(folders),
      applyOrder: (order) => {
        order.push(folder.id);
        return order;
      },
      orderOptions: { allowMissing: true }
    });
    return committed ? folder : null;
  },

  deleteFolder(id) {
    let removedFolder = null;

    return this.commitWithOrder({
      previousOwner: this.getFolders(),
      writeOwner: () => {
        const updatedFolders = this.updateFolders((folders) => {
          const idx = folders.findIndex(f => f.id === id);
          if (idx === -1) return null;
          removedFolder = folders[idx];
          folders.splice(idx, 1);
          return folders;
        });
        return !!updatedFolders && !!removedFolder;
      },
      saveOwner: (folders) => this.saveFolders(folders),
      applyOrder: (latestOrder) => {
        const folderIdx = latestOrder.indexOf(id);
        const filtered = latestOrder.filter(oid => oid !== id);
        const appIds = removedFolder.apps.filter(aid => !filtered.includes(aid));
        let insertAt = folderIdx;
        if (insertAt > filtered.length) insertAt = filtered.length;
        if (insertAt < 0) insertAt = filtered.length;
        filtered.splice(insertAt, 0, ...appIds);
        return filtered;
      }
    });
  },

  renameFolder(id, newName) {
    if (!newName || typeof newName !== 'string' || newName.trim() === '') return false;

    const updatedFolders = this.updateFolders((folders) => {
      const idx = folders.findIndex(f => f.id === id);
      if (idx === -1) return null;
      folders[idx].name = newName.trim();
      return folders;
    });

    return !!updatedFolders;
  },

  addAppToFolder(folderId, appId, rollbackFolders, rollbackOrder) {
    let appAdded = false;
    const previousFolders = rollbackFolders || this.getFolders();
    const previousOrder = rollbackOrder || this.getOrder();
    const restoreOrder = () => {
      if (Array.isArray(previousOrder)) this.saveOrder(previousOrder);
    };

    return this.commitWithOrder({
      previousOwner: previousFolders,
      writeOwner: () => {
        const updatedFolders = this.updateFolders((folders) => {
          const folder = folders.find(f => f.id === folderId);
          if (!folder) return null;
          if (!folder.apps.includes(appId)) {
            folder.apps.push(appId);
            appAdded = true;
          }
          return folders;
        });
        return !!updatedFolders && appAdded;
      },
      saveOwner: (folders) => this.saveFolders(folders),
      restoreOrder,
      onOwnerFailure: () => {
        if (rollbackFolders || rollbackOrder) {
          this.saveFolders(previousFolders);
          restoreOrder();
        }
      },
      applyOrder: (latestOrder) => {
        const filtered = latestOrder.filter(oid => oid !== appId);
        if (filtered.length === latestOrder.length) return latestOrder;
        return filtered;
      }
    });
  },

  // Move app to a folder, removing it from any other folder first
  moveAppToFolder(targetFolderId, appId) {
    const folders = this.getFolders();
    const currentFolder = folders.find(f => f.apps.includes(appId));
    if (currentFolder) {
      if (currentFolder.id === targetFolderId) return true;
      const originalFolders = this.getFolders();
      const originalOrder = this.getOrder();
      const removed = this.removeAppFromFolder(currentFolder.id, appId);
      if (!removed) return false;
      return this.addAppToFolder(targetFolderId, appId, originalFolders, originalOrder);
    }
    return this.addAppToFolder(targetFolderId, appId);
  },

  removeAppFromFolder(folderId, appId) {
    let appRemoved = false;

    return this.commitWithOrder({
      previousOwner: this.getFolders(),
      writeOwner: () => {
        const updatedFolders = this.updateFolders((folders) => {
          const folder = folders.find(f => f.id === folderId);
          if (!folder) return null;
          const idx = folder.apps.indexOf(appId);
          if (idx === -1) return null;
          folder.apps.splice(idx, 1);
          appRemoved = true;
          return folders;
        });
        return !!updatedFolders && appRemoved;
      },
      saveOwner: (folders) => this.saveFolders(folders),
      applyOrder: (latestOrder) => {
        const folderIdx = latestOrder.indexOf(folderId);
        if (folderIdx !== -1) {
          latestOrder.splice(folderIdx + 1, 0, appId);
        } else {
          latestOrder.push(appId);
        }
        return latestOrder;
      }
    });
  },

  reorderFolderApps(folderId, sourceId, toIdx) {
    const updatedFolders = this.updateFolders((folders) => {
      const folder = folders.find(f => f.id === folderId);
      if (!folder) return null;

      const fromIdx = folder.apps.indexOf(sourceId);
      if (fromIdx === -1) return null;

      let targetIdx = toIdx;
      if (targetIdx === -1 || targetIdx > folder.apps.length) {
        targetIdx = folder.apps.length;
      }

      let adjustedToIdx = targetIdx;
      if (fromIdx < targetIdx) {
        adjustedToIdx = targetIdx - 1;
      }

      const newApps = folder.apps.slice();
      const [movedItem] = newApps.splice(fromIdx, 1);
      newApps.splice(adjustedToIdx, 0, movedItem);
      folder.apps = newApps;
      return folders;
    });

    return !!updatedFolders;
  },

  // Convert an insertion index in the app-only sequence (the grid's app
  // icons, folders excluded) into the equivalent insertion index in the full
  // appOrder array (apps and folders interleaved).  Drag-and-drop computes
  // drop positions against the app icons only, so folder slots that precede
  // the drop point must be added back in or the app lands in the wrong slot
  // (issue #599).  -1 is returned unchanged as a "no position" sentinel.
  // Lower indices are not produced by callers (drop indices are clamped to
  // >= 0) and resolve to the same no-position result.
  appIndexToOrderIndex(appOnlyIndex) {
    const order = this.getOrder();
    if (!Array.isArray(order)) return appOnlyIndex;

    if (appOnlyIndex === -1) return -1;

    const folderIds = new Set(this.getFolders().map(folder => folder.id));
    const appsInOrder = order.filter(id => !folderIds.has(id));

    if (appOnlyIndex >= appsInOrder.length) return order.length;
    return order.indexOf(appsInOrder[appOnlyIndex]);
  },

  // Move sourceId to the given placeholder drop index within appOrder.
  // toIdx is the desired insertion position in the current order array;
  // pass -1 or a value beyond the array length to append at the end.
  reorder(sourceId, toIdx) {
    const previousOrder = this.getOrder();
    const updatedOrder = this.updateOrder((order) => {
      const fromIdx = order.indexOf(sourceId);
      if (fromIdx === -1) return null;

      let targetIdx = toIdx;
      if (targetIdx === -1 || targetIdx > order.length) {
        targetIdx = order.length;
      }

      // When moving forward the removal shifts indices left; compensate so the
      // item ends up after the intended drop position.
      let adjustedToIdx = targetIdx;
      if (fromIdx < targetIdx) {
        adjustedToIdx = targetIdx - 1;
      }

      const newOrder = order.slice();
      const [movedItem] = newOrder.splice(fromIdx, 1);
      newOrder.splice(adjustedToIdx, 0, movedItem);
      return newOrder;
    });
    if (!updatedOrder) return false;
    if (!this.reflowGridPositions()) {
      // Keep appOrder and the stored tiles in step: undo the reorder.
      if (Array.isArray(previousOrder)) this.saveOrder(previousOrder);
      if (typeof window.applyGridPlacement === 'function') window.applyGridPlacement();
      return false;
    }

    return true;
  },

  // Reorders change appOrder on purpose, so tile cells follow it again.
  // Returns whether the re-flowed layout was persisted.
  reflowGridPositions() {
    if (!window.AppGridStorage) return false;
    const reflowed = window.AppGridStorage.reflowGridLayout();
    if (typeof window.applyGridPlacement === 'function') window.applyGridPlacement();
    return reflowed;
  },

  // Resolve an app's display name exactly as the grid renders it. This is
  // the single source of truth: app-manager.js and app-folders.js delegate
  // here so sort order can never drift from the displayed names.
  getAppDisplayName(app) {
    if (typeof app.nameKey === 'string' && app.nameKey && window.i18n && typeof window.i18n.t === 'function') {
      return window.i18n.t(app.nameKey);
    }
    const name = app.name || app.nameKey || '';
    if (typeof name === 'string') return name;
    try {
      return String(name);
    } catch {
      return '';
    }
  },

  // Collation follows the selected UI language so translated names sort by
  // that language's rules rather than the browser locale. Falls back to the
  // runtime default when no valid locale tag is available (Intl rejects
  // malformed tags, including the legacy underscore forms like zh_CN).
  createNameCollator() {
    const options = { sensitivity: 'base', numeric: true };
    if (window.i18n && typeof window.i18n.currentLanguage === 'function') {
      const tag = String(window.i18n.currentLanguage() || '').trim().replaceAll('_', '-');
      try {
        return new Intl.Collator(tag, options);
      } catch {
        // Invalid tag; fall through to the runtime default locale.
      }
    }
    return new Intl.Collator(undefined, options);
  },

  // Sort the app icons in appOrder alphabetically by display name while
  // keeping every folder anchored at its current index. Ids that are neither
  // apps nor folders (stale entries awaiting repair) keep their slots too.
  // Returns false when there is nothing persisted to sort; rendering is left
  // to the caller.
  sortAlphabetically() {
    const sorted = !!this.updateOrder((order) => {
      const folderIds = new Set(this.getFolders().map(folder => folder.id));

      // Same precedence as renderAllApps' dedupe: defaults win over a
      // custom app that reuses their id.
      const nameById = new Map();
      (window.defaultApps || []).forEach(app => { nameById.set(app.id, app); });
      this.getCustomApps().forEach(app => {
        if (!nameById.has(app.id)) nameById.set(app.id, app);
      });

      const collator = this.createNameCollator();
      const sortedAppIds = order
        .filter(id => !folderIds.has(id))
        .filter(id => nameById.has(id))
        .sort((a, b) => {
          const result = collator.compare(
            this.getAppDisplayName(nameById.get(a)),
            this.getAppDisplayName(nameById.get(b))
          );
          // Equal names have no intrinsic order; fall back to id for a
          // stable, deterministic arrangement.
          if (result !== 0) return result;
          if (a < b) return -1;
          if (a > b) return 1;
          return 0;
        });

      let appIdx = 0;
      return order.map(id => folderIds.has(id) || !nameById.has(id) ? id : sortedAppIds[appIdx++]);
    });
    if (sorted) this.reflowGridPositions();
    return sorted;
  }
};

window.AppGridState = AppGridState;

// Consolidated app-grid coordination state machine.
// Replaces the ad-hoc _appFoldersDeferred, _appFoldersRendered, _gridRendered,
// and appGridReady flags with a single phase-based object.
window.__appGridState = (() => {
  let _phase = 'idle'; // 'idle' | 'deferred' | 'rendered'
  let _forced = false;
  const valid = new Set(['idle', 'deferred', 'rendered']);
  const api = {
    get phase() { return _phase; },
    setPhase(next) {
      if (!valid.has(next)) return;
      const prev = _phase;
      if (prev === next) return;
      if (!_forced) {
        if (prev === 'rendered') return;
        if (prev === 'deferred' && next === 'idle') return;
      }
      _phase = next;
      if (next === 'rendered') {
        window.dispatchEvent(new CustomEvent('appGridReady'));
      }
    },
    // reset() is intended for test teardown only. Calling it in production
    // code would break the state machine invariant (e.g., allow appGridReady
    // to fire twice on the next render cycle).
    reset() { _forced = true; try { api.setPhase('idle'); } finally { _forced = false; } }
  };
  return api;
})();

Object.defineProperty(window, 'appGridReady', {
  get() { return window.__appGridState.phase === 'rendered'; },
  configurable: true
});

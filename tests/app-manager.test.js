import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';
import { withWindowOverride } from './helpers/window-override.js';
import { failStorageWritesFor, flushDeferredFailureSync } from './helpers/storage-write-failures.js';

beforeAll(() => {
  injectScript('src/core/utils.js');
  injectScript('src/core/toast.js');
  injectScript('src/core/app-grid-storage.js');
  window.escapeHtml = value => String(value).replace(/</g, '&lt;');
  window.validateIconUrl = value => value;
  window.onDomReady = callback => callback();
  window.i18n.t = key => key;
  window.AppGridState = {
    getOrder: () => JSON.parse(localStorage.getItem('appOrder') || 'null'),
    saveOrder: order => localStorage.setItem('appOrder', JSON.stringify(order)),
    getCustomApps: () => JSON.parse(localStorage.getItem('customApps') || '[]'),
    getFolders: () => [],
    getFolderContainingApp: appId => window.AppGridState.getFolders()
      .find(f => Array.isArray(f.apps) && f.apps.includes(appId)) || null,
    getHiddenDefaultApps: () => JSON.parse(localStorage.getItem('hiddenDefaultApps') || '[]'),
    canHideDefaultApp: id => id !== 'settings-app',
    isDefaultHidden: id => JSON.parse(localStorage.getItem('hiddenDefaultApps') || '[]').includes(id),
    setDefaultAppHidden: (id, hidden) => {
      const list = JSON.parse(localStorage.getItem('hiddenDefaultApps') || '[]');
      const next = hidden ? [...new Set([...list, id])] : list.filter(item => item !== id);
      localStorage.setItem('hiddenDefaultApps', JSON.stringify(next));
      return true;
    },
    getAppDisplayName: app => {
      if (app.nameKey && window.i18n && typeof window.i18n.t === 'function') {
        return window.i18n.t(app.nameKey);
      }
      return app.name || app.nameKey || '';
    }
  };
  window.__appGridState = { phase: 'idle', setPhase: vi.fn() };
  const grid = document.createElement('div');
  grid.id = 'app-grid';
  const add = document.createElement('button');
  add.id = 'new-app';
  grid.appendChild(add);
  document.body.appendChild(grid);
  injectScript('src/core/grid-layout.js');
  injectScript('src/ui/app-manager.js');
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('notesEnabled', 'false');
  localStorage.setItem('todoEnabled', 'false');
  document.querySelectorAll('#app-grid .app-icon').forEach(element => element.remove());
});

describe('app manager', () => {
  // Two 1x1 custom tiles side by side on row 0, rendered; the #1855 specs start here.
  function seedCustomPair({ withLayout = false } = {}) {
    localStorage.setItem('customApps', JSON.stringify([
      { id: 'custom-1', name: 'One', url: 'https://one.test', icon: 'one.png' },
      { id: 'custom-2', name: 'Two', url: 'https://two.test', icon: 'two.png' }
    ]));
    localStorage.setItem('appOrder', JSON.stringify(['custom-1', 'custom-2']));
    if (withLayout) {
      localStorage.setItem('gridLayout', JSON.stringify({ version: 1, tiles: [
        { id: 'custom-1', kind: 'app', col: 0, row: 0, w: 1, h: 1 },
        { id: 'custom-2', kind: 'app', col: 1, row: 0, w: 1, h: 1 }
      ] }));
    }
    window.renderAllApps();
  }

  it('exposes immutable default apps and repairs duplicate custom app IDs while rendering', () => {
    expect(window.defaultApps.map(app => app.id)).toEqual(['ai-app', 'weather-app', 'games-app', 'feedback-app', 'settings-app']);
    localStorage.setItem('customApps', JSON.stringify([
      { id: 'custom-1', name: 'One', url: 'https://one.test', icon: 'one.png' },
      { id: 'custom-1', name: 'Duplicate', url: 'https://two.test', icon: 'two.png' }
    ]));

    window.renderAllApps();

    expect(document.querySelectorAll('#app-grid .app-icon')).toHaveLength(6);
    expect(JSON.parse(localStorage.getItem('appOrder'))).toEqual([
      'ai-app', 'weather-app', 'games-app', 'feedback-app', 'settings-app', 'custom-1'
    ]);
  });

  it('places icons on the 12-column grid using gridLayout sizes (#1854)', () => {
    localStorage.setItem('customApps', JSON.stringify([
      { id: 'custom-1', name: 'One', url: 'https://one.test', icon: 'one.png' }
    ]));
    localStorage.setItem('gridLayout', JSON.stringify({ version: 1, tiles: [
      { id: 'custom-1', kind: 'app', col: 6, row: 0, w: 2, h: 2 }
    ] }));

    window.renderAllApps();

    const custom = document.getElementById('custom-1');
    expect([custom.style.gridColumn, custom.style.gridRow]).toEqual(['7 / span 2', '1 / span 2']);
    expect(document.getElementById('ai-app').style.gridColumn).toBe('1 / span 1');
  });

  it('mounts the todo tile in the grid as a grip-only drag and hides it while todo is disabled (#1856)', () => {
    const todo = document.createElement('div');
    todo.id = 'todo-widget';
    todo.className = 'todo-section';
    todo.setAttribute('data-grid-grip', '');
    todo.innerHTML = '<span class="grid-widget-grip"></span><ul id="todo-list"></ul>';
    document.body.appendChild(todo);
    localStorage.setItem('customApps', JSON.stringify([
      { id: 'custom-1', name: 'One', url: 'https://one.test', icon: 'one.png' }
    ]));
    localStorage.setItem('appOrder', JSON.stringify(['custom-1']));
    localStorage.setItem('todoEnabled', 'true');

    try {
      window.applyGridPlacement();

      expect(todo.parentNode.id).toBe('app-grid');
      expect(todo.draggable).toBe(false);
      expect(todo.style.display).toBe('');
      expect(todo.style.gridColumn).toMatch(/ \/ span 6$/);
      expect(todo.style.gridRow).toMatch(/ \/ span 4$/);

      localStorage.setItem('todoEnabled', 'false');
      window.applyGridPlacement();
      expect(todo.style.display).toBe('none');
    } finally {
      todo.remove();
    }
  });

  it('keeps new-app after the last tile instead of backfilling a gap (#1854)', () => {
    localStorage.setItem('customApps', JSON.stringify([
      { id: 'custom-1', name: 'One', url: 'https://one.test', icon: 'one.png' },
      { id: 'custom-wide', name: 'Wide', url: 'https://wide.test', icon: 'wide.png' }
    ]));
    localStorage.setItem('appOrder', JSON.stringify([
      'ai-app', 'weather-app', 'games-app', 'feedback-app', 'settings-app', 'custom-1', 'custom-wide'
    ]));
    localStorage.setItem('gridLayout', JSON.stringify({ version: 1, tiles: [
      { id: 'custom-wide', kind: 'app', col: 0, row: 1, w: 6, h: 1 }
    ] }));

    window.renderAllApps();

    expect(document.getElementById('custom-wide').style.gridRow).toBe('2 / span 1');
    const addApp = document.getElementById('new-app');
    expect([addApp.style.gridColumn, addApp.style.gridRow]).toEqual(['7 / span 1', '2 / span 1']);
  });

  it('reapplies grid placement to folder tiles through the exposed helper (#1854)', () => {
    const folderEl = document.createElement('a');
    folderEl.id = 'folder-1';
    folderEl.className = 'app-icon folder-icon';
    document.getElementById('app-grid').insertBefore(folderEl, document.getElementById('new-app'));
    localStorage.setItem('appFolders', JSON.stringify([{ id: 'folder-1', name: 'F', apps: [] }]));
    localStorage.setItem('appOrder', JSON.stringify(['ai-app', 'weather-app', 'games-app', 'folder-1']));
    localStorage.setItem('gridLayout', JSON.stringify({ version: 1, tiles: [
      { id: 'folder-1', kind: 'folder', col: 3, row: 0, w: 2, h: 2 }
    ] }));

    window.applyGridPlacement();

    expect([folderEl.style.gridColumn, folderEl.style.gridRow]).toEqual(['4 / span 2', '1 / span 2']);
  });

  it('moves a tile onto a cell, pushing the tile it overlaps down and syncing appOrder (#1855)', () => {
    seedCustomPair();

    expect(window.setGridTileRect('custom-2', { col: 0, row: 0 })).toBe(true);

    expect(JSON.parse(localStorage.getItem('appOrder'))[0]).toBe('custom-2');
    expect(document.getElementById('custom-2').style.gridColumn).toBe('1 / span 1');
    expect(document.getElementById('ai-app').style.gridRow).toBe('2 / span 1');
  });

  it('resizes a tile and pushes the tiles it now covers below it (#1855)', () => {
    seedCustomPair({ withLayout: true });

    window.setGridTileSize('custom-1', 2, 2);

    const tiles = window.AppGridStorage.loadGridLayout();
    const resized = tiles.find(tile => tile.id === 'custom-1');
    const pushed = tiles.find(tile => tile.id === 'custom-2');
    expect(resized).toMatchObject({ w: 2, h: 2 });
    expect(pushed.row).toBeGreaterThanOrEqual(resized.row + resized.h);
    expect(window.GridLayout.hasOverlaps(tiles.map(tile => ({ id: tile.id, x: tile.col, y: tile.row, w: tile.w, h: tile.h })))).toBe(false);
  });

  it('re-places the grid from storage and reports false when a resize write is rejected (#1855)', () => {
    seedCustomPair({ withLayout: true });

    const restore = failStorageWritesFor('gridLayout', 'sync');
    let applied;
    try {
      applied = window.setGridTileSize('custom-1', 2, 2);
    } finally {
      restore();
    }

    expect(applied).toBe(false);
    expect(document.getElementById('custom-1').style.gridColumn).toBe('1 / span 1');
    expect(document.getElementById('custom-1').style.gridRow).toBe('1 / span 1');
  });

  it('fails closed for unsafe URLs that bypass persisted-app validation at the render sink', () => {
    window.defaultApps[0].url = 'javascript:alert(document.domain)';
    localStorage.setItem('customApps', JSON.stringify([
      { id: 'unsafe-custom', name: 'Unsafe custom', url: 'javascript:alert(document.domain)', icon: 'unsafe.png' }
    ]));
    localStorage.setItem('appOrder', JSON.stringify(['ai-app', 'unsafe-custom']));

    window.renderAllApps();

    expect(document.getElementById('ai-app').getAttribute('href')).toBe('#');
    expect(document.getElementById('unsafe-custom').getAttribute('href')).toBe('#');
  });

  it('filters hidden built-in apps out of the rendered grid and order', () => {
    localStorage.setItem('hiddenDefaultApps', JSON.stringify(['weather-app']));

    window.renderAllApps();

    expect(document.getElementById('weather-app')).toBeNull();
    expect(document.getElementById('ai-app')).not.toBeNull();
    expect(JSON.parse(localStorage.getItem('appOrder'))).not.toContain('weather-app');
  });

  it('renders built-in visibility checkboxes and toggles hidden state from Settings > Apps', () => {
    const container = document.createElement('div');
    container.id = 'default-app-visibility-list';
    document.body.appendChild(container);

    try {
      window.renderAllApps();

      const appIds = Array.from(container.querySelectorAll('input[type="checkbox"]'))
        .map(checkbox => checkbox.dataset.appId);
      expect(appIds).toEqual(['ai-app', 'weather-app', 'games-app', 'feedback-app']);

      const weatherCheckbox = container.querySelector('[data-app-id="weather-app"]');
      weatherCheckbox.checked = false;
      weatherCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

      expect(JSON.parse(localStorage.getItem('hiddenDefaultApps'))).toEqual(['weather-app']);
      expect(document.getElementById('weather-app')).toBeNull();

      const rebuiltCheckbox = container.querySelector('[data-app-id="weather-app"]');
      expect(rebuiltCheckbox.checked).toBe(false);

      rebuiltCheckbox.checked = true;
      rebuiltCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

      expect(JSON.parse(localStorage.getItem('hiddenDefaultApps'))).toEqual([]);
      expect(document.getElementById('weather-app')).not.toBeNull();
    } finally {
      container.remove();
    }
  });

  it('hides and restores the Games tile from Settings > Apps (#897)', () => {
    const container = document.createElement('div');
    container.id = 'default-app-visibility-list';
    document.body.appendChild(container);

    try {
      window.renderAllApps();

      const gamesCheckbox = container.querySelector('[data-app-id="games-app"]');
      expect(gamesCheckbox).not.toBeNull();
      expect(gamesCheckbox.checked).toBe(true);

      gamesCheckbox.checked = false;
      gamesCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

      expect(JSON.parse(localStorage.getItem('hiddenDefaultApps'))).toEqual(['games-app']);
      expect(document.getElementById('games-app')).toBeNull();

      const rebuiltCheckbox = container.querySelector('[data-app-id="games-app"]');
      expect(rebuiltCheckbox.checked).toBe(false);

      rebuiltCheckbox.checked = true;
      rebuiltCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

      expect(JSON.parse(localStorage.getItem('hiddenDefaultApps'))).toEqual([]);
      expect(document.getElementById('games-app')).not.toBeNull();
      expect(JSON.parse(localStorage.getItem('appOrder'))).toContain('games-app');
    } finally {
      container.remove();
    }
  });

  it('patches only the toggled tile and keeps the visibility list node (#934)', () => {
    const container = document.createElement('div');
    container.id = 'default-app-visibility-list';
    document.body.appendChild(container);

    try {
      window.renderAllApps();

      const checkbox = container.querySelector('[data-app-id="weather-app"]');
      const label = checkbox.closest('label');
      const grid = document.getElementById('app-grid');
      const removeSpy = vi.spyOn(grid, 'removeChild');

      checkbox.checked = false;
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));

      expect(document.getElementById('weather-app')).toBeNull();
      expect(removeSpy).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'weather-app' }));
      expect(container.querySelector('[data-app-id="weather-app"]')).toBe(checkbox);
      expect(checkbox.closest('label')).toBe(label);
      removeSpy.mockRestore();

      const insertSpy = vi.spyOn(grid, 'insertBefore');
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));

      expect(document.getElementById('weather-app')).not.toBeNull();
      expect(insertSpy).toHaveBeenCalledOnce();
      expect(container.querySelector('[data-app-id="weather-app"]')).toBe(checkbox);
      insertSpy.mockRestore();
    } finally {
      container.remove();
    }
  });

  it('restores the visibility checkbox when the change fails to persist (#934)', () => {
    const container = document.createElement('div');
    container.id = 'default-app-visibility-list';
    document.body.appendChild(container);
    const originalSetDefaultAppHidden = window.AppGridState.setDefaultAppHidden;

    try {
      window.renderAllApps();

      const checkbox = container.querySelector('[data-app-id="weather-app"]');
      window.AppGridState.setDefaultAppHidden = () => false;

      checkbox.checked = false;
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));

      expect(checkbox.checked).toBe(true);
      expect(document.getElementById('weather-app')).not.toBeNull();
      expect(JSON.parse(localStorage.getItem('hiddenDefaultApps') || '[]')).toEqual([]);
    } finally {
      window.AppGridState.setDefaultAppHidden = originalSetDefaultAppHidden;
      container.remove();
    }
  });

  it('refreshes the folder preview when a foldered built-in app is hidden (#934)', () => {
    const container = document.createElement('div');
    container.id = 'default-app-visibility-list';
    document.body.appendChild(container);
    const originalGetFolders = window.AppGridState.getFolders;
    const originalAppFolders = window.AppFolders;
    const refreshFolderUI = vi.fn();

    try {
      window.renderAllApps();

      window.AppGridState.getFolders = () => [{ id: 'folder-1', name: 'Folder', apps: ['weather-app'] }];
      window.AppFolders = { refreshFolderUI };

      const checkbox = container.querySelector('[data-app-id="weather-app"]');
      checkbox.checked = false;
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));

      expect(refreshFolderUI).toHaveBeenCalledExactlyOnceWith('folder-1');
    } finally {
      window.AppGridState.getFolders = originalGetFolders;
      if (originalAppFolders === undefined) {
        delete window.AppFolders;
      } else {
        window.AppFolders = originalAppFolders;
      }
      container.remove();
    }
  });

  it('re-syncs the open-in-new-tab checkbox when the grid rebuilds (#934)', () => {
    const openNewTabCheckbox = document.createElement('input');
    openNewTabCheckbox.type = 'checkbox';
    openNewTabCheckbox.id = 'open-new-tab-setting';
    document.body.appendChild(openNewTabCheckbox);

    try {
      localStorage.setItem('openAppsInNewTab', 'false');
      window.renderAllApps();
      expect(openNewTabCheckbox.checked).toBe(false);

      localStorage.setItem('openAppsInNewTab', 'true');
      window.renderAllApps();
      expect(openNewTabCheckbox.checked).toBe(true);
    } finally {
      openNewTabCheckbox.remove();
    }
  });

  it('launches built-in internal apps through the shared launcher (#1010)', () => {
    const aiOpen = vi.fn();

    withWindowOverride('AIService', { open: aiOpen }, () => {
      const aiClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      expect(window.openInternalApp('ai-app', aiClick)).toBe(true);
      expect(aiClick.defaultPrevented).toBe(true);
      expect(aiOpen).toHaveBeenCalledOnce();

      const settingsClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      expect(window.openInternalApp('settings-app', settingsClick)).toBe(true);
      expect(settingsClick.defaultPrevented).toBe(true);
      expect(document.getElementById('settings-modal').classList.contains('modal-open')).toBe(true);
      document.getElementById('settings-modal').classList.remove('modal-open');

      // Non-internal ids (custom apps, Feedback) keep normal link navigation.
      expect(window.openInternalApp('feedback-app')).toBe(false);
      expect(window.openInternalApp('custom-nope')).toBe(false);
    });
  });

  it('binds grid tile clicks to the shared launcher and survives re-attachment (#1010)', () => {
    window.renderAllApps();

    const weatherOpen = vi.fn();

    withWindowOverride('WeatherApp', { open: weatherOpen }, () => {
      document.getElementById('weather-app').click();
      expect(weatherOpen).toHaveBeenCalledOnce();

      // Re-running the bind path (as renderAllApps does) must not double-fire.
      window.renderAllApps();
      document.getElementById('weather-app').click();
      expect(weatherOpen).toHaveBeenCalledTimes(2);
    });
  });
});

describe('app grid item-scoped mutators (#934)', () => {
  const buildCustomApps = count => Array.from({ length: count }, (_, index) => ({
    id: 'custom-' + index,
    name: 'App ' + index,
    url: 'https://app' + index + '.test',
    icon: 'icon-' + index + '.png'
  }));

  it('adds one icon to a 50-app grid without touching the existing nodes', () => {
    localStorage.setItem('customApps', JSON.stringify(buildCustomApps(50)));
    window.renderAllApps();

    const grid = document.getElementById('app-grid');
    const before = Array.from(grid.children);
    expect(before).toHaveLength(57);

    const removeSpy = vi.spyOn(grid, 'removeChild');
    const insertSpy = vi.spyOn(grid, 'insertBefore');

    localStorage.setItem('customApps', JSON.stringify([
      ...buildCustomApps(50),
      { id: 'custom-new', name: 'New', url: 'https://new.test', icon: 'new.png' }
    ]));
    const order = JSON.parse(localStorage.getItem('appOrder'));
    order.push('custom-new');
    localStorage.setItem('appOrder', JSON.stringify(order));

    const added = window.addAppIcon('custom-new');

    expect(added).not.toBeNull();
    expect(removeSpy).not.toHaveBeenCalled();
    expect(insertSpy).toHaveBeenCalledExactlyOnceWith(added, document.getElementById('new-app'));

    const after = Array.from(grid.children);
    expect(after).toHaveLength(before.length + 1);
    const survivors = after.filter(element => element.id !== 'custom-new');
    expect(survivors).toHaveLength(before.length);
    survivors.forEach((element, index) => expect(element).toBe(before[index]));

    removeSpy.mockRestore();
    insertSpy.mockRestore();
  });

  it('renames only the targeted icon app-name', () => {
    localStorage.setItem('customApps', JSON.stringify(buildCustomApps(2)));
    window.renderAllApps();

    const grid = document.getElementById('app-grid');
    const first = document.getElementById('custom-0');
    const second = document.getElementById('custom-1');
    const secondName = second.querySelector('.app-name');
    const secondHtml = second.innerHTML;
    const removeSpy = vi.spyOn(grid, 'removeChild');
    const insertSpy = vi.spyOn(grid, 'insertBefore');

    expect(window.renameAppIcon('custom-0', 'Renamed')).toBe(true);

    expect(first.querySelector('.app-name').textContent).toBe('Renamed');
    expect(first.title).toBe('Renamed');
    expect(document.getElementById('custom-1')).toBe(second);
    expect(second.querySelector('.app-name')).toBe(secondName);
    expect(secondName.textContent).toBe('App 1');
    expect(second.innerHTML).toBe(secondHtml);
    expect(removeSpy).not.toHaveBeenCalled();
    expect(insertSpy).not.toHaveBeenCalled();

    removeSpy.mockRestore();
    insertSpy.mockRestore();
  });

  it('removes exactly one icon', () => {
    localStorage.setItem('customApps', JSON.stringify(buildCustomApps(3)));
    window.renderAllApps();

    const grid = document.getElementById('app-grid');
    const removed = document.getElementById('custom-1');
    const removeSpy = vi.spyOn(grid, 'removeChild');

    expect(window.removeAppIcon('custom-1')).toBe(true);

    expect(removeSpy).toHaveBeenCalledExactlyOnceWith(removed);
    expect(document.getElementById('custom-1')).toBeNull();
    expect(document.getElementById('custom-0')).not.toBeNull();
    expect(document.getElementById('custom-2')).not.toBeNull();

    removeSpy.mockRestore();
  });

  it('swaps one thumbnail in place', () => {
    localStorage.setItem('customApps', JSON.stringify(buildCustomApps(2)));
    window.renderAllApps();

    const first = document.getElementById('custom-0');
    const second = document.getElementById('custom-1');
    const secondImage = second.querySelector('img');

    expect(window.updateAppIcon('custom-0', 'https://cdn.test/new.png')).toBe(true);

    expect(first.querySelector('img').getAttribute('src')).toBe('https://cdn.test/new.png');
    expect(document.getElementById('custom-1')).toBe(second);
    expect(second.querySelector('img')).toBe(secondImage);
    expect(secondImage.getAttribute('src')).toBe('icon-1.png');
  });

  it('re-positions existing icons to match the persisted order', () => {
    localStorage.setItem('customApps', JSON.stringify(buildCustomApps(3)));
    window.renderAllApps();

    const grid = document.getElementById('app-grid');
    const first = document.getElementById('custom-0');
    const second = document.getElementById('custom-1');
    const third = document.getElementById('custom-2');

    const order = JSON.parse(localStorage.getItem('appOrder'));
    const withoutFirst = order.filter(id => id !== 'custom-0');
    withoutFirst.splice(2, 0, 'custom-0');
    localStorage.setItem('appOrder', JSON.stringify(withoutFirst));

    expect(window.syncAppGridOrder()).toBe(true);

    const children = Array.from(grid.children);
    expect(children.map(element => element.id)).toEqual([...withoutFirst, 'new-app']);
    expect(children).toContain(first);
    expect(children).toContain(second);
    expect(children).toContain(third);
  });

  it('rebuilds through a single DocumentFragment insertion', () => {
    localStorage.setItem('customApps', JSON.stringify(buildCustomApps(3)));
    const grid = document.getElementById('app-grid');
    const insertSpy = vi.spyOn(grid, 'insertBefore');

    window.renderAllApps();

    const fragmentInserts = insertSpy.mock.calls.filter(args => args[0] instanceof DocumentFragment);
    expect(fragmentInserts).toHaveLength(1);
    expect(fragmentInserts[0][1]).toBe(document.getElementById('new-app'));

    insertSpy.mockRestore();
  });
});

describe('async rejected app-grid writes resync the UI (#1238)', () => {
  const SAVE_ERROR_MESSAGE = 'Failed to save app changes. Your last action was not saved.';
  const restorers = [];
  let visibilityList;

  beforeEach(() => {
    visibilityList = document.createElement('div');
    visibilityList.id = 'default-app-visibility-list';
    document.body.appendChild(visibilityList);
    window.showToast = vi.fn();
  });

  afterEach(async () => {
    // Drain any failure/resync timers this test scheduled so they cannot
    // fire against the next test's reset DOM/storage state.
    await flushDeferredFailureSync();
    await flushDeferredFailureSync();
    while (restorers.length > 0) {
      restorers.pop()();
    }
    delete window.showToast;
    visibilityList.remove();
  });

  function failWriteFor(key, mode) {
    const restore = failStorageWritesFor(key, mode);
    restorers.push(restore);
    return restore;
  }

  it('re-paints the grid tile and Settings checkbox after an async rejected hide write', async () => {
    window.renderAllApps();
    const checkbox = visibilityList.querySelector('[data-app-id="weather-app"]');
    expect(checkbox).not.toBeNull();
    expect(checkbox.checked).toBe(true);

    failWriteFor('hiddenDefaultApps', 'async');

    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    // Optimistic half: setItem returned true, so the tile is dropped and
    // storage reports the app hidden while chrome.storage has not accepted it.
    expect(document.getElementById('weather-app')).toBeNull();
    expect(JSON.parse(localStorage.getItem('hiddenDefaultApps'))).toEqual(['weather-app']);
    expect(checkbox.checked).toBe(false);
    expect(window.showToast).not.toHaveBeenCalled();

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    // The bridge rolled its cache back; the resync repaints both the tile and
    // the rebuilt checkbox from the restored store, with a single toast.
    expect(localStorage.getItem('hiddenDefaultApps')).toBeNull();
    expect(document.getElementById('weather-app')).not.toBeNull();
    expect(visibilityList.querySelector('[data-app-id="weather-app"]').checked).toBe(true);
    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error', { duration: 3000 });
  });

  it('drops a ghost custom-app tile after an async rejected customApps write', async () => {
    window.renderAllApps();
    const ghost = { id: 'ghost-app', name: 'Ghost', url: 'https://ghost.test', icon: 'ghost.png' };

    failWriteFor('customApps', 'async');

    // Mirrors the add-app success path: the bridge accepts the write
    // optimistically, then addAppIcon puts the tile on the grid.
    localStorage.setItem('customApps', JSON.stringify([ghost]));
    const order = JSON.parse(localStorage.getItem('appOrder'));
    order.push(ghost.id);
    localStorage.setItem('appOrder', JSON.stringify(order));
    expect(window.addAppIcon(ghost)).not.toBeNull();
    expect(document.getElementById('ghost-app')).not.toBeNull();
    expect(window.showToast).not.toHaveBeenCalled();

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    // customApps rolled back: the ghost tile must disappear without a reload.
    expect(localStorage.getItem('customApps')).toBeNull();
    expect(document.getElementById('ghost-app')).toBeNull();
    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error', { duration: 3000 });
  });
});

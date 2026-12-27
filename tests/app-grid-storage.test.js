import { injectScript } from './helpers/inject-script.js';
import { failStorageWritesFor, flushDeferredFailureSync } from './helpers/storage-write-failures.js';

beforeAll(() => {
  // toast.js provides window.showToast for app-grid-storage's save errors.
  injectScript('src/core/toast.js');
  injectScript('src/core/utils.js');
  injectScript('src/core/app-grid-storage.js');
});

describe('AppGridStorage gridLayout migration (#1853)', () => {
  const GRID_KEYS = ['appOrder', 'appFolders', 'hiddenDefaultApps', 'gridLayout', 'notesEnabled', 'todoEnabled'];
  const resetGridKeys = () => GRID_KEYS.forEach(key => localStorage.removeItem(key));
  beforeEach(() => {
    resetGridKeys();
    localStorage.setItem('notesEnabled', 'false');
    localStorage.setItem('todoEnabled', 'false');
  });
  afterEach(resetGridKeys);

  it('places appOrder entries 1x1 in sequence, wrapping after 12 columns', () => {
    const ids = Array.from({ length: 13 }, (_, i) => `app-${i}`);
    localStorage.setItem('appOrder', JSON.stringify(ids));

    const tiles = AppGridStorage.loadGridLayout();

    expect(tiles.map(tile => tile.id)).toEqual(ids);
    expect(tiles[11]).toEqual({ id: 'app-11', kind: 'app', col: 11, row: 0, w: 1, h: 1 });
    expect(tiles[12]).toEqual({ id: 'app-12', kind: 'app', col: 0, row: 1, w: 1, h: 1 });
    expect(JSON.parse(localStorage.getItem('gridLayout')).version).toBe(1);
  });

  it('turns folders into folder tiles and drops apps already inside a folder', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a', 'folder-1', 'app-b', 'app-c']));
    localStorage.setItem('appFolders', JSON.stringify([{ id: 'folder-1', name: 'Work', apps: ['app-b'] }]));

    const tiles = AppGridStorage.loadGridLayout();

    expect(tiles.map(tile => [tile.id, tile.kind])).toEqual([
      ['app-a', 'app'],
      ['folder-1', 'folder'],
      ['app-c', 'app']
    ]);
  });

  it('ignores malformed folder records instead of throwing during migration', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a', 'folder-1']));
    localStorage.setItem('appFolders', JSON.stringify([null, { id: 'folder-1', name: 'Work', apps: [] }]));

    expect(AppGridStorage.loadGridLayout().map(tile => [tile.id, tile.kind])).toEqual([
      ['app-a', 'app'],
      ['folder-1', 'folder']
    ]);
  });

  it('excludes hidden default apps from top-level tiles', () => {
    localStorage.setItem('appOrder', JSON.stringify(['games-app', 'notes-app']));
    localStorage.setItem('hiddenDefaultApps', JSON.stringify(['games-app']));

    expect(AppGridStorage.loadGridLayout().map(tile => tile.id)).toEqual(['notes-app']);
  });

  it('keeps stored cells across appOrder rebuilds and reflow resets them', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a', 'app-b']));
    AppGridStorage.saveGridLayout([
      { id: 'app-a', kind: 'app', col: 4, row: 2, w: 1, h: 1 },
      { id: 'app-b', kind: 'app', col: 0, row: 0, w: 1, h: 1 }
    ]);

    AppGridStorage.saveOrder(['app-a', 'app-b', 'app-c']);
    expect(AppGridStorage.loadGridLayout()).toEqual([
      { id: 'app-a', kind: 'app', col: 4, row: 2, w: 1, h: 1 },
      { id: 'app-b', kind: 'app', col: 0, row: 0, w: 1, h: 1 },
      { id: 'app-c', kind: 'app', col: 1, row: 0, w: 1, h: 1 }
    ]);

    AppGridStorage.reflowGridLayout();
    expect(AppGridStorage.loadGridLayout().map(tile => [tile.id, tile.col, tile.row])).toEqual([
      ['app-a', 0, 0],
      ['app-b', 1, 0],
      ['app-c', 2, 0]
    ]);
  });

  it('moves a stored cell out of the way when it would overlap a wider tile', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a', 'app-b']));
    AppGridStorage.saveGridLayout([
      { id: 'app-a', kind: 'app', col: 0, row: 0, w: 3, h: 1 },
      { id: 'app-b', kind: 'app', col: 1, row: 0, w: 1, h: 1 }
    ]);

    expect(AppGridStorage.loadGridLayout().find(tile => tile.id === 'app-b')).toMatchObject({ col: 3, row: 0 });
  });

  it('keeps stored sizes by id and first-fits around them', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a', 'app-b']));
    AppGridStorage.saveGridLayout([{ id: 'app-a', kind: 'app', col: 0, row: 0, w: 2, h: 2 }]);

    const tiles = AppGridStorage.loadGridLayout();

    expect(tiles).toEqual([
      { id: 'app-a', kind: 'app', col: 0, row: 0, w: 2, h: 2 },
      { id: 'app-b', kind: 'app', col: 2, row: 0, w: 1, h: 1 }
    ]);
  });

  it('drops stored grid tiles without valid integer sizes instead of looping', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a', 'app-b']));
    localStorage.setItem('gridLayout', JSON.stringify({ version: 1, tiles: [
      { id: 'app-a', kind: 'app', col: 0, row: 0 },
      { id: 'app-b', kind: 'app', col: 0, row: 0, w: 2, h: 'x' }
    ] }));

    expect(AppGridStorage.loadGridLayout().map(tile => [tile.id, tile.w, tile.h])).toEqual([
      ['app-a', 1, 1],
      ['app-b', 1, 1]
    ]);
  });

  it('keeps the grid layout in step with appOrder on save and survives a reload', () => {
    AppGridStorage.saveOrder(['app-a', 'app-b']);
    AppGridStorage.saveOrder(['app-b', 'app-a']);
    const tiles = AppGridStorage.loadGridLayout();

    expect(tiles.map(tile => tile.id)).toEqual(['app-b', 'app-a']);
    expect(JSON.parse(localStorage.getItem('gridLayout')).tiles).toEqual(tiles);
  });
});

describe('AppGridStorage', () => {
  it('persists arrays and uses safe defaults for absent or corrupted values', () => {
    expect(AppGridStorage.loadOrder()).toBeNull();
    expect(AppGridStorage.saveCustomApps([{ id: 'custom-1' }])).toBe(true);
    expect(AppGridStorage.loadCustomApps()).toEqual([{ id: 'custom-1' }]);

    localStorage.setItem('appFolders', '{broken');
    expect(AppGridStorage.loadFolders()).toEqual([]);
  });

  it('skips URL migration writes when utils.js is unavailable but keeps saves fail-closed', () => {
    const normalize = window.normalizeCustomAppUrl;
    const stored = JSON.stringify([{ id: 'custom-2', url: 'example.com' }]);
    localStorage.setItem('customApps', stored);
    delete window.normalizeCustomAppUrl;

    try {
      expect(AppGridStorage.loadCustomApps()).toEqual([{ id: 'custom-2', url: 'example.com' }]);
      expect(localStorage.getItem('customApps')).toBe(stored);
      expect(AppGridStorage.saveCustomApps([{ id: 'custom-3', url: 'example.com' }])).toBe(false);
    } finally {
      window.normalizeCustomAppUrl = normalize;
    }
  });

  it('shows a save error only for app-grid storage write failures', () => {
    window.dispatchEvent(new CustomEvent('storageBridgeWriteError', { detail: { key: 'theme' } }));
    expect(document.querySelector('.toast-notification')).toBeNull();

    window.dispatchEvent(new CustomEvent('storageBridgeWriteError', { detail: { key: 'appOrder' } }));
    expect(document.querySelector('.toast-notification').textContent).toContain('Failed to save app changes');
  });

  it('repaints only after a macrotask for hiddenDefaultApps and customApps (#1238)', async () => {
    const renderAllApps = vi.fn();
    const renderDefaultAppVisibilityList = vi.fn();
    window.renderAllApps = renderAllApps;
    window.renderDefaultAppVisibilityList = renderDefaultAppVisibilityList;

    try {
      // appOrder owns its folder repair in context-menu.js, so a rejected
      // appOrder write must never trigger the full-grid repaint.
      window.dispatchEvent(new CustomEvent('storageBridgeWriteError', { detail: { key: 'appOrder' } }));
      await flushDeferredFailureSync();
      expect(renderAllApps).not.toHaveBeenCalled();
      expect(renderDefaultAppVisibilityList).not.toHaveBeenCalled();

      // The bridge rolls its cache back after dispatching, so the repaint has
      // to wait one macrotask to read the restored store.
      window.dispatchEvent(new CustomEvent('storageBridgeWriteError', { detail: { key: 'hiddenDefaultApps' } }));
      expect(renderAllApps).not.toHaveBeenCalled();
      expect(renderDefaultAppVisibilityList).not.toHaveBeenCalled();
      await flushDeferredFailureSync();
      expect(renderAllApps).toHaveBeenCalledOnce();
      expect(renderDefaultAppVisibilityList).toHaveBeenCalledOnce();

      window.dispatchEvent(new CustomEvent('storageBridgeWriteError', { detail: { key: 'customApps' } }));
      await flushDeferredFailureSync();
      expect(renderAllApps).toHaveBeenCalledTimes(2);
      expect(renderDefaultAppVisibilityList).toHaveBeenCalledTimes(2);
    } finally {
      delete window.renderAllApps;
      delete window.renderDefaultAppVisibilityList;
    }
  });

  it('does not let a recovery repaint retry a failing customApps migration (#1238)', async () => {
    // Legacy stored URL: every loadCustomApps() read normalizes it and would
    // normally persist the normalized value, so a recovery repaint that
    // persisted the migration would fail, repaint, and fail forever while the
    // write rejection lasts.
    const legacyApps = [{ id: 'legacy-app', name: 'Legacy', url: 'example.com' }];
    localStorage.setItem('customApps', JSON.stringify(legacyApps));

    const restoreWrites = failStorageWritesFor('customApps', 'async');
    const originals = {
      showToast: window.showToast,
      renderAllApps: window.renderAllApps,
      renderDefaultAppVisibilityList: window.renderDefaultAppVisibilityList
    };
    let renderedApps = null;
    // Mirror the real render path: renderAllApps reads customApps through
    // AppGridStorage.loadCustomApps() during the repaint.
    const renderAllApps = vi.fn(() => {
      renderedApps = window.AppGridStorage.loadCustomApps();
    });
    const renderDefaultAppVisibilityList = vi.fn();
    const showToast = vi.fn();
    window.showToast = showToast;
    window.renderAllApps = renderAllApps;
    window.renderDefaultAppVisibilityList = renderDefaultAppVisibilityList;

    try {
      // Simulate the original rejected customApps write.
      window.dispatchEvent(new CustomEvent('storageBridgeWriteError', { detail: { key: 'customApps' } }));
      expect(showToast).toHaveBeenCalledTimes(1);

      // Drive several failure/repaint cycles. Without a non-persisting
      // recovery read, each cycle re-attempts the migration, fails again,
      // and repaints again.
      for (let cycle = 0; cycle < 4; cycle++) {
        await flushDeferredFailureSync();
      }

      // Exactly one repaint and one toast: no endless retry cycle.
      expect(renderAllApps).toHaveBeenCalledTimes(1);
      expect(renderDefaultAppVisibilityList).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledTimes(1);
      // The recovery still renders the normalized URL in memory...
      expect(renderedApps).toEqual([
        { id: 'legacy-app', name: 'Legacy', url: 'https://example.com' }
      ]);
      // ...without persisting it while the write rejection persists.
      expect(JSON.parse(localStorage.getItem('customApps'))).toEqual(legacyApps);
    } finally {
      restoreWrites();
      for (const [name, original] of Object.entries(originals)) {
        if (original === undefined) {
          delete window[name];
        } else {
          window[name] = original;
        }
      }
      // Drain any failure/resync timers this test scheduled so they cannot
      // fire against the next test's state.
      await flushDeferredFailureSync();
      await flushDeferredFailureSync();
    }
  });
});

describe('AppGridStorage widget tiles (issue #1856)', () => {
  const WIDGET_KEYS = ['appOrder', 'appFolders', 'hiddenDefaultApps', 'gridLayout', 'weatherEnabled', 'pomodoro', 'notesEnabled', 'todoEnabled'];
  const resetWidgetKeys = () => WIDGET_KEYS.forEach(key => localStorage.removeItem(key));
  beforeEach(() => {
    resetWidgetKeys();
    localStorage.setItem('notesEnabled', 'false');
    localStorage.setItem('todoEnabled', 'false');
  });
  afterEach(resetWidgetKeys);

  it('gives the todo list a 6x4 tile by default and omits it once todo is disabled', () => {
    localStorage.removeItem('todoEnabled');
    localStorage.setItem('appOrder', JSON.stringify(['app-a']));
    expect(AppGridStorage.loadGridLayout()).toContainEqual({ id: 'todo-widget', kind: 'widget', col: 1, row: 0, w: 6, h: 4 });

    localStorage.setItem('todoEnabled', 'false');
    expect(AppGridStorage.loadGridLayout().map(tile => tile.id)).toEqual(['app-a']);
  });

  it('removes the retired todo-app id from appOrder and hiddenDefaultApps', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a', 'todo-app', 'app-b']));
    localStorage.setItem('hiddenDefaultApps', JSON.stringify(['todo-app', 'weather-app']));

    expect(AppGridStorage.loadOrder()).toEqual(['app-a', 'app-b']);
    expect(AppGridStorage.loadHiddenDefaultApps()).toEqual(['weather-app']);
    expect(JSON.parse(localStorage.getItem('appOrder'))).toEqual(['app-a', 'app-b']);
    expect(JSON.parse(localStorage.getItem('hiddenDefaultApps'))).toEqual(['weather-app']);
  });

  it('adds an enabled widget as a 3x2 tile after the apps, without writing it to appOrder', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a']));
    localStorage.setItem('weatherEnabled', 'true');

    const tiles = AppGridStorage.loadGridLayout();

    expect(tiles).toContainEqual({ id: 'weather-widget', kind: 'widget', col: 1, row: 0, w: 3, h: 2 });
    expect(JSON.parse(localStorage.getItem('appOrder'))).toEqual(['app-a']);
  });

  it('gives an enabled Pomodoro the default 3x2 tile', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a']));
    localStorage.setItem('pomodoro', JSON.stringify({ enabled: true }));

    const tiles = AppGridStorage.loadGridLayout();

    expect(tiles).toContainEqual({ id: 'pomodoro-widget', kind: 'widget', col: 1, row: 0, w: 3, h: 2 });
  });

  it('gives notes a 6x3 tile by default and omits it once notes are disabled', () => {
    localStorage.removeItem('notesEnabled');
    localStorage.setItem('appOrder', JSON.stringify(['app-a']));
    expect(AppGridStorage.loadGridLayout()).toContainEqual({ id: 'notes-widget', kind: 'widget', col: 1, row: 0, w: 6, h: 3 });

    localStorage.setItem('notesEnabled', 'false');
    expect(AppGridStorage.loadGridLayout().map(tile => tile.id)).toEqual(['app-a']);
  });

  it('drops a previously saved widget tile once its feature is disabled', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a']));
    localStorage.setItem('pomodoro', JSON.stringify({ enabled: false }));
    localStorage.setItem('gridLayout', JSON.stringify({
      version: 1,
      tiles: [
        { id: 'app-a', kind: 'app', col: 0, row: 0, w: 1, h: 1 },
        { id: 'pomodoro-widget', kind: 'widget', col: 5, row: 3, w: 4, h: 1 }
      ]
    }));

    const tiles = AppGridStorage.loadGridLayout();

    expect(tiles.map(tile => tile.id)).toEqual(['app-a']);
  });

  it('omits a widget tile while its feature is disabled', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a']));
    localStorage.setItem('pomodoro', JSON.stringify({ enabled: false }));

    const tiles = AppGridStorage.loadGridLayout();

    expect(tiles.map(tile => tile.id)).toEqual(['app-a']);
  });

  it('keeps a stored widget tile position and size when the layout is rebuilt', () => {
    localStorage.setItem('appOrder', JSON.stringify(['app-a']));
    localStorage.setItem('pomodoro', JSON.stringify({ enabled: true }));
    localStorage.setItem('gridLayout', JSON.stringify({
      version: 1,
      tiles: [
        { id: 'app-a', kind: 'app', col: 0, row: 0, w: 1, h: 1 },
        { id: 'pomodoro-widget', kind: 'widget', col: 5, row: 3, w: 4, h: 1 }
      ]
    }));

    const tiles = AppGridStorage.loadGridLayout();

    expect(tiles).toContainEqual({ id: 'pomodoro-widget', kind: 'widget', col: 5, row: 3, w: 4, h: 1 });
  });
});

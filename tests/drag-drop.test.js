import { describe, expect, it, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';
import { DEFAULT_APPS } from './helpers/default-apps.js';

// app-manager.js provides setGridTileRect and reads these globals while it
// renders on load. bootstrap normally supplies grid-layout.js.
beforeAll(() => {
  window.readDefaultOnFlag = () => false;
  window.applyAppLinkAttributes = (anchor, url) => { anchor.href = url; };
  injectScript('src/core/utils.js');
  injectScript('src/core/grid-layout.js');
});

function buildGrid(iconSpecs) {
  const grid = document.createElement('div');
  grid.id = 'app-grid';
  Object.defineProperty(grid, 'offsetWidth', { configurable: true, value: 600 });
  grid.getBoundingClientRect = () => ({
    left: 0, top: 0, width: 600, height: 200, right: 600, bottom: 200
  });
  document.body.appendChild(grid);

  const icons = {};
  iconSpecs.forEach(({ id, className }) => {
    const el = document.createElement('a');
    el.id = id;
    el.className = className;
    el.draggable = true;
    Object.defineProperty(el, 'offsetWidth', { configurable: true, value: 60 });
    Object.defineProperty(el, 'offsetHeight', { configurable: true, value: 60 });
    Object.defineProperty(el, 'offsetTop', { configurable: true, value: 0 });
    grid.appendChild(el);
    icons[id] = el;
  });
  return { grid, icons };
}

describe('App grid drag-and-drop cleanup', () => {
  it('does not throw when the app grid disappears before dragend', () => {
    const grid = document.createElement('div');
    grid.id = 'app-grid';

    const icon = document.createElement('a');
    icon.id = 'custom-app-1';
    icon.className = 'app-icon custom-app drag-over-folder';
    grid.appendChild(icon);
    document.body.appendChild(grid);

    injectScript('src/features/drag-drop.js');
    grid.remove();

    const errors = [];
    const onError = (event) => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener('error', onError);

    try {
      icon.dispatchEvent(new Event('dragend', { bubbles: true }));
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });
});

// jsdom has no layout, so stub the app grid's computed track geometry to match
// css/core.css: 12 columns of minmax(64px, 1fr) tracks, 32px row gap, and
// clamp(20px, 5vw, 56px) side padding (56px at the widths these tests model).
function stubAppGridGeometry() {
  const realGetComputedStyle = window.getComputedStyle.bind(window);
  return vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
    if (el.id !== 'app-grid') return realGetComputedStyle(el, pseudo);
    return {
      columnGap: '0px',
      rowGap: '32px',
      paddingLeft: '56px',
      paddingRight: '56px',
      gridTemplateColumns: Array(12).fill('64px').join(' ')
    };
  });
}

describe('App grid drag-and-drop with folders present', () => {
  beforeAll(() => {
    injectScript('src/core/app-grid-storage.js');
    injectScript('src/core/app-grid-state.js');
    injectScript('src/ui/app-manager.js');
  });

  beforeEach(() => {
    localStorage.clear();
    // Drop any leftover grids so drag-drop.js binds to the fresh test grid.
    document.querySelectorAll('#app-grid').forEach((el) => el.remove());
    // Fake timers so the drop bounce's setTimeout(cleanup, 500) fallback in
    // drag-drop.js (which jsdom never fires via animationend) is a fake timer
    // that afterEach clears, instead of a real one firing 500ms after teardown.
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('lands the app where the placeholder was shown when folders are present (#599)', () => {
    // Repro from issue #599: appOrder = [A, B, C, F1, F2]. Dragging app A to
    // the last slot previously produced ['B','C','F1','A','F2'] because the
    // drop index was computed over app icons only but applied to the full
    // order. It must land after both folders. The icons run in the same
    // order as appOrder; folder icons share the app-icon class but are
    // excluded from drag index math, which is the mismatch that triggered
    // the bug.
    AppGridStorage.saveOrder(['A', 'B', 'C', 'F1', 'F2']);
    AppGridStorage.saveCustomApps([
      { id: 'A', url: 'https://a.example', name: 'A' },
      { id: 'B', url: 'https://b.example', name: 'B' },
      { id: 'C', url: 'https://c.example', name: 'C' }
    ]);
    AppGridStorage.saveFolders([
      { id: 'F1', name: 'One', apps: [] },
      { id: 'F2', name: 'Two', apps: [] }
    ]);

    const { grid, icons } = buildGrid([
      { id: 'A', className: 'app-icon custom-app' },
      { id: 'B', className: 'app-icon custom-app' },
      { id: 'C', className: 'app-icon custom-app' },
      { id: 'F1', className: 'app-icon folder-icon' },
      { id: 'F2', className: 'app-icon folder-icon' }
    ]);
    const appA = icons.A;

    // Run rAF callbacks synchronously so no frame callback is left pending
    // to fire against the removed grid after the test tears down.
    vi.stubGlobal('requestAnimationFrame', (cb) => {
      cb();
      return 0;
    });
    const geometrySpy = stubAppGridGeometry();

    try {
      injectScript('src/features/drag-drop.js');

      const dataTransfer = {
        effectAllowed: '',
        dropEffect: '',
        setData: () => {},
        setDragImage: () => {}
      };

      // Start dragging app A.
      const dragStart = new Event('dragstart', { bubbles: true });
      Object.defineProperty(dragStart, 'dataTransfer', { value: dataTransfer });
      appA.dispatchEvent(dragStart);

      // Drag to the bottom-right of the grid. calculateDropIndex derives the
      // cell from measured geometry (padding, gap, item width) and clamps the
      // result to the end of the app-only list, so pointing past the last slot
      // always lands after both trailing folders — without the coordinates
      // depending on getGridLayout's fallback constants in drag-drop.js.
      const gridRect = grid.getBoundingClientRect();
      const dragOver = new Event('dragover', { bubbles: true });
      Object.defineProperties(dragOver, {
        dataTransfer: { value: dataTransfer },
        clientX: { value: gridRect.right - 1 },
        clientY: { value: gridRect.bottom - 1 }
      });
      document.body.dispatchEvent(dragOver);

      const drop = new Event('drop', { bubbles: true });
      Object.defineProperty(drop, 'dataTransfer', { value: dataTransfer });
      grid.dispatchEvent(drop);

      expect(AppGridState.getOrder()).toEqual(['B', 'C', 'F1', 'F2', 'A']);
    } finally {
      // Clean up the drag session and remove the grid.
      grid.dispatchEvent(new Event('dragend', { bubbles: true }));
      grid.remove();
      geometrySpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('App grid drag-and-drop of built-in apps into folders (#1010)', () => {
  const dataTransfer = {
    effectAllowed: '',
    dropEffect: '',
    setData: () => {},
    setDragImage: () => {}
  };

  beforeAll(() => {
    injectScript('src/core/app-grid-storage.js');
    injectScript('src/core/app-grid-state.js');
    window.defaultApps = Object.freeze(DEFAULT_APPS.map((app) => ({ ...app })));
  });

  beforeEach(() => {
    localStorage.clear();
    document.querySelectorAll('#app-grid').forEach((el) => el.remove());
    vi.useFakeTimers();
    window.AppFolders = { refreshFolderUI: vi.fn() };
    window.removeAppIcon = vi.fn();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    delete window.AppFolders;
    delete window.removeAppIcon;
  });

  function dispatchDragEvent(element, type, { clientX = 100, clientY = 50 } = {}) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, {
      dataTransfer: { value: dataTransfer },
      clientX: { value: clientX },
      clientY: { value: clientY }
    });
    element.dispatchEvent(event);
    return event;
  }

  function finishDrag(grid) {
    grid.dispatchEvent(new Event('dragend', { bubbles: true }));
    grid.remove();
    vi.unstubAllGlobals();
  }

  function startFolderDropScenario(order) {
    AppGridStorage.saveOrder(order);
    AppGridStorage.saveFolders([{ id: 'F1', name: 'Tools', apps: [] }]);

    // Run rAF callbacks synchronously so no frame callback is left pending
    // to fire against the removed grid after the test tears down.
    vi.stubGlobal('requestAnimationFrame', (cb) => {
      cb();
      return 0;
    });

    const iconSpecs = order.map((id) => ({
      id,
      className: id === 'F1' ? 'app-icon folder-icon' : 'app-icon default-app'
    }));
    return buildGrid(iconSpecs);
  }

  function dragIconToFolder(sourceIcon, folderIcon) {
    dispatchDragEvent(sourceIcon, 'dragstart');
    return dispatchDragEvent(folderIcon, 'dragover');
  }

  it('highlights and drops a hideable built-in onto a folder', () => {
    const { grid, icons } = startFolderDropScenario(['ai-app', 'weather-app', 'F1']);

    try {
      injectScript('src/features/drag-drop.js');

      const overFolder = dragIconToFolder(icons['weather-app'], icons.F1);
      expect(overFolder.defaultPrevented).toBe(true);
      expect(icons.F1.classList.contains('drag-over-folder')).toBe(true);
      expect(icons.F1.classList.contains('drag-over-folder-rejected')).toBe(false);

      dispatchDragEvent(icons.F1, 'drop');

      expect(AppGridState.getFolders()[0].apps).toEqual(['weather-app']);
      expect(AppGridState.getOrder()).toEqual(['ai-app', 'F1']);
      // A folder move must not hide the built-in; restore stays a
      // folder-membership concern, not a hiddenDefaultApps one.
      expect(AppGridStorage.loadHiddenDefaultApps()).toEqual([]);
      expect(window.removeAppIcon).toHaveBeenCalledExactlyOnceWith('weather-app');
      expect(window.AppFolders.refreshFolderUI).toHaveBeenCalledExactlyOnceWith('F1');
    } finally {
      finishDrag(grid);
    }
  });

  it('rejects dragging Settings onto a folder', () => {
    const { grid, icons } = startFolderDropScenario(['settings-app', 'weather-app', 'F1']);

    try {
      injectScript('src/features/drag-drop.js');

      dragIconToFolder(icons['settings-app'], icons.F1);
      expect(icons.F1.classList.contains('drag-over-folder-rejected')).toBe(true);
      expect(icons.F1.classList.contains('drag-over-folder')).toBe(false);

      dispatchDragEvent(icons.F1, 'drop');

      expect(AppGridState.getFolders()[0].apps).toEqual([]);
      expect(AppGridState.getOrder()).toEqual(['settings-app', 'weather-app', 'F1']);
      expect(window.removeAppIcon).not.toHaveBeenCalled();
    } finally {
      finishDrag(grid);
    }
  });
});

describe('App grid drag-and-drop first-icon offsetTop (issue #1092)', () => {
  const dataTransfer = {
    effectAllowed: '',
    dropEffect: '',
    setData: () => {},
    setDragImage: () => {}
  };

  beforeAll(() => {
    injectScript('src/core/app-grid-storage.js');
    injectScript('src/core/app-grid-state.js');
    injectScript('src/ui/app-manager.js');
  });

  beforeEach(() => {
    localStorage.clear();
    document.querySelectorAll('#app-grid').forEach((el) => el.remove());
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('honors a first icon flush at offsetTop 0 instead of substituting the 30px fallback', () => {
    // buildGrid stubs every icon with offsetTop 0, which the old
    // `offsetTop || 30` treated as missing and replaced with a phantom 30 px,
    // shifting drop-index math one row upward near the top of the grid.
    AppGridStorage.saveOrder(['A', 'B', 'C', 'D', 'E']);
    AppGridStorage.saveCustomApps([
      { id: 'A', url: 'https://a.example', name: 'A' },
      { id: 'B', url: 'https://b.example', name: 'B' },
      { id: 'C', url: 'https://c.example', name: 'C' },
      { id: 'D', url: 'https://d.example', name: 'D' },
      { id: 'E', url: 'https://e.example', name: 'E' }
    ]);

    const { grid, icons } = buildGrid([
      { id: 'A', className: 'app-icon custom-app' },
      { id: 'B', className: 'app-icon custom-app' },
      { id: 'C', className: 'app-icon custom-app' },
      { id: 'D', className: 'app-icon custom-app' },
      { id: 'E', className: 'app-icon custom-app' }
    ]);

    vi.stubGlobal('requestAnimationFrame', (cb) => {
      cb();
      return 0;
    });
    const geometrySpy = stubAppGridGeometry();

    try {
      injectScript('src/features/drag-drop.js');

      const dragStart = new Event('dragstart', { bubbles: true });
      Object.defineProperty(dragStart, 'dataTransfer', { value: dataTransfer });
      icons.B.dispatchEvent(dragStart);

      // With 60px icons and a 32px row gap, row 1 starts at y=92 when the
      // first icon's offsetTop of 0 is honored. The phantom-30 offset used to
      // push y=115 into row 0, dropping B to the front instead of at the end.
      const dragOver = new Event('dragover', { bubbles: true });
      Object.defineProperties(dragOver, {
        dataTransfer: { value: dataTransfer },
        clientX: { value: 75 },
        clientY: { value: 115 }
      });
      document.body.dispatchEvent(dragOver);

      const drop = new Event('drop', { bubbles: true });
      Object.defineProperty(drop, 'dataTransfer', { value: dataTransfer });
      grid.dispatchEvent(drop);

      expect(AppGridState.getOrder()).toEqual(['A', 'C', 'D', 'E', 'B']);
    } finally {
      grid.dispatchEvent(new Event('dragend', { bubbles: true }));
      grid.remove();
      geometrySpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('App grid drag-and-drop uses the grid column count (#1868)', () => {
  beforeAll(() => {
    injectScript('src/core/app-grid-storage.js');
    injectScript('src/core/app-grid-state.js');
    injectScript('src/ui/app-manager.js');
  });

  beforeEach(() => {
    localStorage.clear();
    // The storage shim applies clear() asynchronously; a pending gridLayout
    // write from the previous test would otherwise survive into this one.
    localStorage.removeItem('gridLayout');
    document.querySelectorAll('#app-grid').forEach((el) => el.remove());
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('maps a pointer over track 3 of 12 to cell 3 and pushes the tile there down', () => {
    const ids = ['A', 'B', 'C', 'D', 'E', 'F'];
    AppGridStorage.saveOrder(ids);
    AppGridStorage.saveCustomApps(ids.map((id) => ({ id, url: `https://${id}.example`, name: id })));
    const { grid, icons } = buildGrid(ids.map((id) => ({ id, className: 'app-icon custom-app' })));

    vi.stubGlobal('requestAnimationFrame', (cb) => {
      cb();
      return 0;
    });
    const geometrySpy = stubAppGridGeometry();
    const dataTransfer = { effectAllowed: '', dropEffect: '', setData: () => {}, setDragImage: () => {} };

    try {
      injectScript('src/features/drag-drop.js');

      const dragStart = new Event('dragstart', { bubbles: true });
      Object.defineProperty(dragStart, 'dataTransfer', { value: dataTransfer });
      icons.A.dispatchEvent(dragStart);

      // Column 3 starts at paddingLeft (56) + 3 * 64px track pitch.
      const dragOver = new Event('dragover', { bubbles: true });
      Object.defineProperties(dragOver, {
        dataTransfer: { value: dataTransfer },
        clientX: { value: 56 + 3 * 64 + 5 },
        clientY: { value: 30 }
      });
      document.body.dispatchEvent(dragOver);

      const drop = new Event('drop', { bubbles: true });
      Object.defineProperty(drop, 'dataTransfer', { value: dataTransfer });
      grid.dispatchEvent(drop);

      // D sat on cell 3 and is pushed to the row below; reading order follows.
      expect(AppGridState.getOrder()).toEqual(['B', 'C', 'A', 'E', 'F', 'D']);
      expect(AppGridStorage.loadGridLayout().find((tile) => tile.id === 'A')).toMatchObject({ col: 3, row: 0 });
      expect(AppGridStorage.loadGridLayout().find((tile) => tile.id === 'D')).toMatchObject({ col: 3, row: 1 });
    } finally {
      grid.dispatchEvent(new Event('dragend', { bubbles: true }));
      grid.remove();
      geometrySpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('pushes the hovered app down when a folder tile precedes it in the grid', () => {
    // Flow cells: A (0), F1 (1), B (2), C (3, dragged). Dropping C on B's cell
    // takes that cell, and B is pushed to the row below. The folder cell must
    // not shift which cell the pointer maps to.
    const order = ['A', 'F1', 'B', 'C'];
    AppGridStorage.saveOrder(order);
    AppGridStorage.saveCustomApps(['A', 'B', 'C'].map((id) => ({ id, url: `https://${id}.example`, name: id })));
    AppGridStorage.saveFolders([{ id: 'F1', name: 'One', apps: [] }]);
    const { grid, icons } = buildGrid([
      { id: 'A', className: 'app-icon custom-app' },
      { id: 'F1', className: 'app-icon folder-icon' },
      { id: 'B', className: 'app-icon custom-app' },
      { id: 'C', className: 'app-icon custom-app' }
    ]);

    vi.stubGlobal('requestAnimationFrame', (cb) => {
      cb();
      return 0;
    });
    const geometrySpy = stubAppGridGeometry();
    const dataTransfer = { effectAllowed: '', dropEffect: '', setData: () => {}, setDragImage: () => {} };

    try {
      injectScript('src/features/drag-drop.js');

      const dragStart = new Event('dragstart', { bubbles: true });
      Object.defineProperty(dragStart, 'dataTransfer', { value: dataTransfer });
      icons.C.dispatchEvent(dragStart);

      // Cell 2 is column 2 of row 0, which holds app B.
      const dragOver = new Event('dragover', { bubbles: true });
      Object.defineProperties(dragOver, {
        dataTransfer: { value: dataTransfer },
        clientX: { value: 56 + 2 * 64 + 10 },
        clientY: { value: 30 }
      });
      document.body.dispatchEvent(dragOver);

      const drop = new Event('drop', { bubbles: true });
      Object.defineProperty(drop, 'dataTransfer', { value: dataTransfer });
      grid.dispatchEvent(drop);

      expect(AppGridState.getOrder()).toEqual(['A', 'F1', 'C', 'B']);
    } finally {
      grid.dispatchEvent(new Event('dragend', { bubbles: true }));
      grid.remove();
      geometrySpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('tile resize from the keyboard and pointer (#1855)', () => {
  beforeAll(() => {
    injectScript('src/core/app-grid-storage.js');
  });

  beforeEach(() => {
    localStorage.clear();
    document.querySelectorAll('#app-grid').forEach((el) => el.remove());
    window.setGridTileSize = vi.fn();
    localStorage.setItem('appOrder', JSON.stringify(['custom-1']));
    localStorage.setItem('gridLayout', JSON.stringify({ version: 1, tiles: [
      { id: 'custom-1', kind: 'app', col: 0, row: 0, w: 1, h: 1 }
    ] }));
  });

  afterEach(() => {
    delete window.setGridTileSize;
  });

  function buildResizableGrid() {
    const { grid, icons } = buildGrid([{ id: 'custom-1', className: 'app-icon custom-app' }]);
    const handle = document.createElement('span');
    handle.className = 'app-resize-handle';
    icons['custom-1'].appendChild(handle);
    injectScript('src/features/drag-drop.js');
    return { grid, tile: icons['custom-1'], handle };
  }

  it('Shift+Arrow resizes the focused tile one cell at a time, clamped to 1..6', () => {
    const { tile } = buildResizableGrid();
    const press = (key, shiftKey = true) => tile.dispatchEvent(
      new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
    );

    press('ArrowDown', false);
    expect(window.setGridTileSize).not.toHaveBeenCalled();

    press('ArrowDown');
    expect(window.setGridTileSize).toHaveBeenLastCalledWith('custom-1', 1, 2);

    localStorage.setItem('gridLayout', JSON.stringify({ version: 1, tiles: [
      { id: 'custom-1', kind: 'app', col: 0, row: 0, w: 1, h: 6 }
    ] }));
    press('ArrowDown');
    expect(window.setGridTileSize).toHaveBeenCalledTimes(1);
  });

  it('cancels an in-progress resize on window blur without saving', () => {
    const { handle } = buildResizableGrid();

    handle.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 100, clientY: 100, bubbles: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 100, bubbles: true }));
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new MouseEvent('mouseup', { clientX: 300, clientY: 100, bubbles: true }));

    expect(window.setGridTileSize).not.toHaveBeenCalled();
  });
});

describe('grip-only widget tiles (#1856)', () => {
  beforeAll(() => {
    injectScript('src/core/app-grid-storage.js');
    injectScript('src/core/app-grid-state.js');
  });

  beforeEach(() => {
    localStorage.clear();
    document.querySelectorAll('#app-grid').forEach((el) => el.remove());
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (cb) => {
      cb();
      return 0;
    });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function dispatchDragStart(element) {
    const event = new Event('dragstart', { bubbles: true, cancelable: true });
    Object.defineProperties(event, {
      dataTransfer: { value: { effectAllowed: '', setData: () => {}, setDragImage: () => {} } },
      clientX: { value: 100 },
      clientY: { value: 50 }
    });
    element.dispatchEvent(event);
  }

  function buildNotesTile() {
    const { grid } = buildGrid([]);
    const tile = document.createElement('div');
    tile.id = 'notes-widget';
    tile.className = 'notes-section grid-widget';
    tile.setAttribute('data-grid-grip', '');
    tile.innerHTML = '<span class="grid-widget-grip"></span><textarea class="note-textarea"></textarea>';
    grid.appendChild(tile);
    injectScript('src/features/drag-drop.js');
    return tile;
  }

  it('does not start a tile move from text inside the tile', () => {
    const tile = buildNotesTile();

    dispatchDragStart(tile.querySelector('textarea'));

    expect(tile.classList.contains('dragging')).toBe(false);
  });

  it('starts a tile move from the grip', () => {
    const tile = buildNotesTile();

    dispatchDragStart(tile.querySelector('.grid-widget-grip'));

    expect(tile.classList.contains('dragging')).toBe(true);
  });
});

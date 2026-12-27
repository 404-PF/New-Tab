import { injectScript } from './helpers/inject-script.js';
import { withWindowOverride } from './helpers/window-override.js';

beforeAll(() => {
  injectScript('src/features/accessibility.js');
});

beforeEach(() => {
  document.body.className = '';
  document.querySelectorAll('#a11y-test-app-grid, #a11y-test-modal, #a11y-opener, #a11y-inert-sibling, .onboarding-overlay, .toast-notification, #bg-confirm-dialog')
    .forEach(el => el.remove());
  document.getElementById('folder-popup-apps')?.remove();

  let grid = document.getElementById('app-grid');
  if (!grid) {
    grid = document.createElement('div');
    grid.id = 'app-grid';
    document.body.appendChild(grid);
  }

  const settingsModal = document.getElementById('settings-modal');
  if (settingsModal) {
    settingsModal.className = '';
    settingsModal.innerHTML = '<div><button type="button" id="settings-first">First</button><button type="button" id="settings-last">Last</button></div>';
  }

  window.AppGridState = {
    getOrder: vi.fn(() => ['app-1', 'app-2', 'app-3']),
    reorder: vi.fn(() => true),
    getFolders: vi.fn(() => []),
    reorderFolderApps: vi.fn(() => true),
    moveAppToFolder: vi.fn(() => true)
  };
  window.renderAllApps = vi.fn();
});

afterEach(() => {
  const settingsModal = document.getElementById('settings-modal');
  if (settingsModal) settingsModal.className = '';
  window.Accessibility.refresh();

  const grid = document.getElementById('app-grid');
  if (grid) grid.remove();
});

describe('Accessibility - modal semantics and focus management', () => {
  it('adds dialog semantics, traps Tab, inerts background, and restores focus', async () => {
    const opener = document.createElement('button');
    opener.id = 'a11y-opener';
    opener.textContent = 'Open settings';
    document.body.appendChild(opener);
    opener.focus();

    const modal = document.getElementById('settings-modal');
    modal.classList.add('modal-open');

    window.Accessibility.refresh();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(modal.getAttribute('role')).toBe('dialog');
    expect(modal.getAttribute('aria-modal')).toBe('true');
    expect(modal.getAttribute('aria-labelledby')).toBe('settings-modal-accessibility-label');
    expect(opener.hasAttribute('inert')).toBe(true);

    const first = document.getElementById('settings-first');
    const last = document.getElementById('settings-last');

    last.focus();
    last.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true
    }));
    expect(document.activeElement).toBe(first);

    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true
    }));
    expect(document.activeElement).toBe(last);

    first.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true
    }));
    expect(modal.classList.contains('modal-open')).toBe(false);
    expect(opener.hasAttribute('inert')).toBe(false);
    // Focus is restored in requestAnimationFrame. jsdom flushes that on a
    // timer, so wait for the opener instead of sleeping a fixed interval.
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('adds dialog semantics, traps Tab, and restores focus for the bg confirm dialog (#968)', async () => {
    const opener = document.createElement('button');
    opener.id = 'a11y-opener';
    opener.textContent = 'Delete background';
    document.body.appendChild(opener);
    opener.focus();

    const dialog = document.createElement('div');
    dialog.id = 'bg-confirm-dialog';
    dialog.className = 'bg-confirm-dialog screen-overlay bg-confirm-open';
    dialog.innerHTML =
      '<div class="bg-confirm-overlay"></div>' +
      '<div class="bg-confirm-content">' +
        '<h3 class="bg-confirm-title">Delete Background</h3>' +
        '<div class="bg-confirm-message">This custom background will be permanently removed.</div>' +
        '<div class="bg-confirm-actions">' +
          '<button type="button" class="bg-confirm-cancel">Cancel</button>' +
          '<button type="button" class="bg-confirm-delete">Delete</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(dialog);

    window.Accessibility.refresh();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('bg-confirm-dialog-accessibility-title');
    expect(document.getElementById('bg-confirm-dialog-accessibility-title')).toBe(dialog.querySelector('.bg-confirm-title'));
    expect(opener.hasAttribute('inert')).toBe(true);

    const cancel = dialog.querySelector('.bg-confirm-cancel');
    const del = dialog.querySelector('.bg-confirm-delete');

    del.focus();
    del.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(cancel);

    cancel.focus();
    cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(del);

    cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    expect(dialog.classList.contains('bg-confirm-open')).toBe(false);
    expect(opener.hasAttribute('inert')).toBe(false);
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));

    dialog.remove();
  });

  it('does not mutate a modal label that is already correct', async () => {
    const observeStableLabel = async (modal, expectedText) => {
      window.Accessibility.refresh();
      await new Promise(resolve => setTimeout(resolve, 0));
      const label = modal.querySelector('[data-accessibility-modal-label]');
      expect(label).not.toBeNull();
      expect(label.textContent).toBe(expectedText);

      const mutations = [];
      const observer = new MutationObserver(records => mutations.push(...records));
      observer.observe(label, { childList: true });
      window.Accessibility.refresh();
      await new Promise(resolve => setTimeout(resolve, 0));
      observer.disconnect();
      expect(mutations).toHaveLength(0);
      expect(label.textContent).toBe(expectedText);
    };

    await observeStableLabel(document.getElementById('settings-modal'), 'settings');

    const fallbackModal = document.createElement('div');
    fallbackModal.id = 'add-app-modal';
    document.body.appendChild(fallbackModal);
    try {
      await observeStableLabel(fallbackModal, 'add app modal');
    } finally {
      fallbackModal.remove();
    }
  });
});

describe('Accessibility - app grid keyboard interaction', () => {
  it('refreshes the translated grid label', () => {
    const grid = document.getElementById('app-grid');
    const app = document.createElement('a');
    app.id = 'app-1';
    app.href = '#';
    app.className = 'app-icon custom-app';
    app.innerHTML = '<span class="app-name">App 1</span>';
    grid.appendChild(app);

    const originalT = window.i18n.t;
    try {
      window.i18n.t = (key, replacements) => {
        if (key === 'apps') return 'Applications';
        return originalT.call(window.i18n, key, replacements);
      };
      window.Accessibility.refreshGrid();
      expect(grid.getAttribute('aria-label')).toBe('Applications');

      window.i18n.t = (key, replacements) => {
        if (key === 'apps') return 'Anwendungen';
        return originalT.call(window.i18n, key, replacements);
      };
      window.Accessibility.refreshGrid();
      expect(grid.getAttribute('aria-label')).toBe('Anwendungen');
    } finally {
      window.i18n.t = originalT;
    }
  });

  it('keeps the live region accessible while a modal is open', () => {
    const modal = document.getElementById('settings-modal');
    modal.classList.add('modal-open');

    window.Accessibility.refresh();

    const liveRegion = document.getElementById('accessibility-live-region');
    expect(liveRegion).toBeTruthy();
    expect(liveRegion.inert).toBe(false);
    expect(liveRegion.hasAttribute('inert')).toBe(false);
  });

  it('keeps the onboarding overlay and toasts non-inert while a modal is open (#898)', () => {
    const modal = document.getElementById('settings-modal');
    modal.classList.add('modal-open');

    const overlay = document.createElement('div');
    overlay.className = 'onboarding-overlay';
    document.body.appendChild(overlay);

    const toast = document.createElement('div');
    toast.className = 'toast-notification';
    toast.setAttribute('role', 'alert');
    document.body.appendChild(toast);

    const sibling = document.createElement('div');
    sibling.id = 'a11y-inert-sibling';
    document.body.appendChild(sibling);

    window.Accessibility.refresh();

    expect(overlay.inert).toBe(false);
    expect(overlay.hasAttribute('inert')).toBe(false);
    expect(toast.inert).toBe(false);
    expect(toast.hasAttribute('inert')).toBe(false);
    expect(sibling.inert).toBe(true);
    expect(sibling.hasAttribute('inert')).toBe(true);

    overlay.remove();
    toast.remove();
    sibling.remove();
    modal.classList.remove('modal-open');
    window.Accessibility.refresh();
  });

  it('keeps the What\'s New modal interactive while Settings is open', () => {
    const modal = document.getElementById('settings-modal');
    modal.classList.add('modal-open');

    const releaseNotes = document.createElement('div');
    releaseNotes.className = 'release-notes-modal';
    document.body.appendChild(releaseNotes);

    window.Accessibility.refresh();

    expect(releaseNotes.inert).toBe(false);
    expect(releaseNotes.hasAttribute('inert')).toBe(false);

    releaseNotes.remove();
    modal.classList.remove('modal-open');
    window.Accessibility.refresh();
  });

  it('keeps the onboarding tour controls in the Tab cycle while a modal is open (#898)', async () => {
    const modal = document.getElementById('settings-modal');
    modal.classList.add('modal-open');

    const overlay = document.createElement('div');
    overlay.className = 'onboarding-overlay';
    overlay.innerHTML =
      '<button type="button" id="tour-close">Close</button>' +
      '<button type="button" id="tour-next">Next</button>';
    document.body.appendChild(overlay);

    window.Accessibility.refresh();
    await new Promise(resolve => setTimeout(resolve, 0));

    const first = document.getElementById('settings-first');
    const last = document.getElementById('settings-last');
    const next = document.getElementById('tour-next');

    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true
    }));
    expect(document.activeElement).toBe(next);

    next.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true
    }));
    expect(document.activeElement).toBe(first);

    last.focus();
    const forwardTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true
    });
    last.dispatchEvent(forwardTab);
    expect(forwardTab.defaultPrevented).toBe(false);

    overlay.remove();
    modal.classList.remove('modal-open');
    window.Accessibility.refresh();
  });

  it('adds grid semantics, roving tabindex, arrow navigation, and keyboard reorder', async () => {
    const grid = document.getElementById('app-grid');
    grid.innerHTML = '';

    ['app-1', 'app-2', 'app-3'].forEach((id, index) => {
      const cell = document.createElement('a');
      cell.id = id;
      cell.href = '#';
      cell.className = 'app-icon custom-app';
      cell.innerHTML = '<span class="app-name">App ' + (index + 1) + '</span>';
      grid.appendChild(cell);
    });

    const addApp = document.createElement('a');
    addApp.id = 'new-app';
    addApp.href = '#';
    addApp.className = 'app-icon default-app';
    addApp.textContent = 'Add app';
    grid.appendChild(addApp);

    window.Accessibility.refreshGrid();
    expect(addApp.getAttribute('role')).toBeNull();

    expect(grid.getAttribute('role')).toBe('grid');
    const cells = [...grid.querySelectorAll('.app-icon')].filter(cell => cell.id !== 'new-app');
    expect(cells.every(cell => cell.getAttribute('role') === 'gridcell')).toBe(true);
    expect(cells.filter(cell => cell.tabIndex === 0)).toHaveLength(1);

    cells[0].focus();
    cells[0].dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true
    }));
    expect(document.activeElement).toBe(cells[1]);

    cells[1].dispatchEvent(new KeyboardEvent('keydown', {
      key: ' ',
      bubbles: true,
      cancelable: true
    }));
    expect(cells[1].getAttribute('aria-grabbed')).toBe('true');

    cells[1].dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true
    }));
    expect(document.activeElement).toBe(cells[2]);

    cells[2].dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true
    }));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(window.AppGridState.reorder).toHaveBeenCalledWith('app-2', 2);
    expect(cells[1].getAttribute('aria-grabbed')).toBe('false');
  });

  function buildCells(container, count) {
    const cells = [];
    for (let i = 0; i < count; i++) {
      const cell = document.createElement('a');
      cell.id = 'a11y-cell-' + (i + 1);
      cell.href = '#';
      cell.className = 'app-icon custom-app';
      cell.innerHTML = '<span class="app-name">App ' + (i + 1) + '</span>';
      container.appendChild(cell);
      cells.push(cell);
    }
    return cells;
  }

  function pressKey(cell, key) {
    const event = new KeyboardEvent('keydown', {
      key: key,
      bubbles: true,
      cancelable: true
    });
    cell.dispatchEvent(event);
    return event;
  }

  it('moves focus with Home and End on a single-row app grid (#867)', () => {
    const grid = document.getElementById('app-grid');
    grid.innerHTML = '';
    const cells = buildCells(grid, 5);
    window.Accessibility.refreshGrid();

    cells[2].focus();
    const homeEvent = pressKey(cells[2], 'Home');
    expect(homeEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cells[0]);

    cells[2].focus();
    const endEvent = pressKey(cells[2], 'End');
    expect(endEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cells[4]);
  });

  it('moves focus with Home and End on a single-row folder popup (#867)', () => {
    const popup = document.createElement('div');
    popup.id = 'folder-popup-apps';
    document.body.appendChild(popup);
    const cells = buildCells(popup, 4);
    window.Accessibility.refreshGrid();

    cells[1].focus();
    const homeEvent = pressKey(cells[1], 'Home');
    expect(homeEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cells[0]);

    cells[1].focus();
    const endEvent = pressKey(cells[1], 'End');
    expect(endEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cells[3]);
  });

  const createAppTile = (grid, id, name, className) => {
    const tile = document.createElement('a');
    tile.id = id;
    tile.href = '#';
    tile.className = className;
    tile.innerHTML = '<span class="app-name">' + name + '</span>';
    grid.appendChild(tile);
    return tile;
  };

  const setupBuiltInGrid = (order) => {
    const grid = document.getElementById('app-grid');
    grid.innerHTML = '';
    window.AppGridState.getOrder = vi.fn(() => order);
    window.AppGridState.canHideDefaultApp = (id) => id !== 'settings-app';
    return grid;
  };

  it('moves a hideable built-in into a folder with the keyboard (#1010)', () => {
    const grid = setupBuiltInGrid(['ai-app', 'folder-1']);
    const removeAppIcon = vi.fn();

    const ai = createAppTile(grid, 'ai-app', 'AI', 'app-icon default-app');
    const folder = createAppTile(grid, 'folder-1', 'Tools', 'app-icon folder-icon');

    window.Accessibility.refreshGrid();

    withWindowOverride('removeAppIcon', removeAppIcon, () => {
      ai.focus();
      pressKey(ai, ' ');
      expect(ai.getAttribute('aria-grabbed')).toBe('true');

      pressKey(folder, ' ');

      expect(window.AppGridState.moveAppToFolder).toHaveBeenCalledWith('folder-1', 'ai-app');
      expect(removeAppIcon).toHaveBeenCalledExactlyOnceWith('ai-app');
      expect(ai.getAttribute('aria-grabbed')).toBe('false');
    });
  });

  it('keeps Settings out of the keyboard folder-move path (#1010)', () => {
    const grid = setupBuiltInGrid(['settings-app', 'folder-1']);

    const settings = createAppTile(grid, 'settings-app', 'Settings', 'app-icon default-app');
    const folder = createAppTile(grid, 'folder-1', 'Tools', 'app-icon folder-icon');

    window.Accessibility.refreshGrid();

    settings.focus();
    pressKey(settings, ' ');
    expect(settings.getAttribute('aria-grabbed')).toBe('true');

    pressKey(folder, ' ');

    expect(window.AppGridState.moveAppToFolder).not.toHaveBeenCalled();
    expect(settings.getAttribute('aria-grabbed')).toBe('false');
  });

  it('arms the keyboard context menu for hideable built-ins but not Settings (#1010)', () => {
    const grid = setupBuiltInGrid(['ai-app', 'settings-app']);

    const ai = createAppTile(grid, 'ai-app', 'AI', 'app-icon default-app');
    const settings = createAppTile(grid, 'settings-app', 'Settings', 'app-icon default-app');

    window.Accessibility.refreshGrid();

    ai.focus();
    const aiEvent = pressKey(ai, 'F10');
    expect(aiEvent.defaultPrevented).toBe(false);
    // Shift+F10 is the conventional context-menu chord.
    ai.focus();
    const shiftF10 = new KeyboardEvent('keydown', {
      key: 'F10',
      shiftKey: true,
      bubbles: true,
      cancelable: true
    });
    ai.dispatchEvent(shiftF10);
    expect(shiftF10.defaultPrevented).toBe(true);

    settings.focus();
    const settingsEvent = new KeyboardEvent('keydown', {
      key: 'ContextMenu',
      bubbles: true,
      cancelable: true
    });
    settings.dispatchEvent(settingsEvent);
    expect(settingsEvent.defaultPrevented).toBe(false);
  });

  it('restores focus to the tile after Edit opens and closes the app modal (#1082)', async () => {
    const grid = document.getElementById('app-grid');
    grid.innerHTML = '';
    const cell = createAppTile(grid, 'app-1', 'App 1', 'app-icon custom-app');
    window.Accessibility.refreshGrid();

    // Plain stubs: this suite only exercises accessibility.js, which needs
    // the menu item and modal to exist in the DOM.
    const menu = document.createElement('div');
    menu.id = 'app-context-menu';
    menu.innerHTML =
      '<div id="rename-app" class="context-menu-item">Rename</div>' +
      '<div id="edit-app" class="context-menu-item">Edit</div>';
    document.body.appendChild(menu);

    const modal = document.createElement('div');
    modal.id = 'add-app-modal';
    document.body.appendChild(modal);

    try {
      cell.focus();
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

      // Clicking Edit arms pendingModalOpener with the keyboard/menu opener.
      document.getElementById('edit-app').click();

      modal.classList.add('modal-open');
      window.Accessibility.refresh();
      await new Promise(resolve => setTimeout(resolve, 0));

      modal.classList.remove('modal-open');
      window.Accessibility.refresh();
      await vi.waitFor(() => expect(document.activeElement).toBe(cell));
    } finally {
      modal.classList.remove('modal-open');
      menu.remove();
      modal.remove();
      window.Accessibility.refresh();
    }
  });

  it('keeps multi-row arrow navigation and Home/End intact (#867)', () => {
    const grid = document.getElementById('app-grid');
    grid.innerHTML = '';
    const cells = buildCells(grid, 6);
    cells.forEach((cell, index) => {
      const top = index < 3 ? 0 : 100;
      cell.getBoundingClientRect = () => ({
        top: top,
        bottom: top + 80,
        left: (index % 3) * 100,
        right: (index % 3) * 100 + 80,
        width: 80,
        height: 80,
        x: (index % 3) * 100,
        y: top
      });
    });
    window.Accessibility.refreshGrid();

    cells[4].focus();
    pressKey(cells[4], 'ArrowUp');
    expect(document.activeElement).toBe(cells[1]);

    cells[1].focus();
    pressKey(cells[1], 'ArrowDown');
    expect(document.activeElement).toBe(cells[4]);

    cells[4].focus();
    pressKey(cells[4], 'Home');
    expect(document.activeElement).toBe(cells[0]);

    cells[0].focus();
    pressKey(cells[0], 'End');
    expect(document.activeElement).toBe(cells[5]);
  });
});

describe('Accessibility - widget tiles keyboard access (#1918)', () => {
  const dispatchKey = (target, key) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  let tiles;
  let originalStorage;
  let originalLayout;
  let originalSetRect;
  let originalApplyPlacement;

  beforeEach(() => {
    const grid = document.getElementById('app-grid');
    grid.innerHTML =
      '<a id="app-1" href="#" class="app-icon custom-app"><span class="app-name">App 1</span></a>' +
      '<div id="notes-widget" class="notes-section grid-widget"><textarea class="note-textarea"></textarea></div>' +
      '<a id="app-2" href="#" class="app-icon custom-app"><span class="app-name">App 2</span></a>';

    tiles = [
      { id: 'app-1', kind: 'app', col: 0, row: 0, w: 1, h: 1 },
      { id: 'notes-widget', kind: 'widget', col: 2, row: 0, w: 6, h: 3 },
      { id: 'app-2', kind: 'app', col: 8, row: 0, w: 1, h: 1 }
    ];
    originalStorage = window.AppGridStorage;
    originalLayout = window.GridLayout;
    originalSetRect = window.setGridTileRect;
    originalApplyPlacement = window.applyGridPlacement;
    // Stateful stubs: writes land in `tiles`, and applyGridPlacement renders from storage.
    window.AppGridStorage = {
      loadGridLayout: vi.fn(() => structuredClone(tiles)),
      loadOrder: vi.fn(() => ['app-1', 'app-2']),
      saveGridLayout: vi.fn(next => {
        tiles = structuredClone(next);
        return true;
      }),
      saveOrder: vi.fn(() => true)
    };
    window.GridLayout = { COLUMNS: 12 };
    window.applyGridPlacement = vi.fn(() => {
      window.AppGridStorage.loadGridLayout().forEach(tile => {
        const el = document.getElementById(tile.id);
        if (el) el.style.gridColumn = `${tile.col + 1} / span ${tile.w}`;
      });
    });
    window.setGridTileRect = vi.fn((id, rect) => {
      const tile = tiles.find(item => item.id === id);
      tile.col = rect.col;
      tile.row = rect.row;
      window.applyGridPlacement();
      return true;
    });
    window.applyGridPlacement();
    window.Accessibility.refreshGrid();
  });

  afterEach(() => {
    window.AppGridStorage = originalStorage;
    window.GridLayout = originalLayout;
    window.setGridTileRect = originalSetRect;
    window.applyGridPlacement = originalApplyPlacement;
    document.getElementById('app-grid').innerHTML = '';
  });

  it('reaches widget tiles with arrow navigation and labels them as grid cells', () => {
    const notes = document.getElementById('notes-widget');
    const app1 = document.getElementById('app-1');
    const app2 = document.getElementById('app-2');

    expect(notes.getAttribute('role')).toBe('gridcell');
    expect(notes.getAttribute('aria-label')).toBeTruthy();

    app1.focus();
    dispatchKey(app1, 'ArrowRight');
    expect(document.activeElement).toBe(notes);

    dispatchKey(notes, 'ArrowRight');
    expect(document.activeElement).toBe(app2);
  });

  it('does not hijack arrow keys typed inside a widget control', () => {
    const notes = document.getElementById('notes-widget');
    const textarea = notes.querySelector('textarea');
    textarea.focus();

    const event = dispatchKey(textarea, 'ArrowRight');
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(textarea);
  });

  it('moves a widget tile from the keyboard with Space, arrows, and Space to drop', () => {
    const notes = document.getElementById('notes-widget');
    notes.focus();

    dispatchKey(notes, ' ');
    expect(notes.getAttribute('aria-grabbed')).toBe('true');

    dispatchKey(notes, 'ArrowRight');
    expect(window.setGridTileRect).toHaveBeenLastCalledWith('notes-widget', { col: 3, row: 0 });
    dispatchKey(notes, 'ArrowDown');
    expect(window.setGridTileRect).toHaveBeenLastCalledWith('notes-widget', { col: 3, row: 1 });

    dispatchKey(notes, ' ');
    expect(notes.classList.contains('keyboard-picked-up')).toBe(false);
    expect(notes.getAttribute('aria-grabbed')).toBe('false');
  });

  it('drops a widget with Enter and keeps the move', () => {
    const notes = document.getElementById('notes-widget');
    notes.focus();

    dispatchKey(notes, ' ');
    dispatchKey(notes, 'ArrowRight');
    dispatchKey(notes, 'Enter');

    expect(notes.classList.contains('keyboard-picked-up')).toBe(false);
    expect(notes.getAttribute('aria-grabbed')).toBe('false');
    expect(tiles.find(tile => tile.id === 'notes-widget').col).toBe(3);
    expect(window.AppGridStorage.saveGridLayout).not.toHaveBeenCalled();
  });

  it('restores the live grid when a widget move is cancelled with Escape', () => {
    const notes = document.getElementById('notes-widget');
    notes.focus();

    dispatchKey(notes, ' ');
    dispatchKey(notes, 'ArrowRight');
    expect(notes.style.gridColumn).toBe('4 / span 6');

    dispatchKey(notes, 'Escape');

    expect(window.AppGridStorage.saveGridLayout).toHaveBeenLastCalledWith([
      { id: 'app-1', kind: 'app', col: 0, row: 0, w: 1, h: 1 },
      { id: 'notes-widget', kind: 'widget', col: 2, row: 0, w: 6, h: 3 },
      { id: 'app-2', kind: 'app', col: 8, row: 0, w: 1, h: 1 }
    ]);
    expect(window.AppGridStorage.saveOrder).toHaveBeenLastCalledWith(['app-1', 'app-2']);
    expect(tiles.find(tile => tile.id === 'notes-widget').col).toBe(2);
    expect(notes.style.gridColumn).toBe('3 / span 6');
    expect(notes.classList.contains('keyboard-picked-up')).toBe(false);
  });

  it('cancels a widget move with Escape after focus moves to another tile', () => {
    const notes = document.getElementById('notes-widget');
    const app1 = document.getElementById('app-1');
    notes.focus();

    dispatchKey(notes, ' ');
    dispatchKey(notes, 'ArrowRight');
    app1.focus();
    dispatchKey(app1, 'Escape');

    expect(tiles.find(tile => tile.id === 'notes-widget').col).toBe(2);
    expect(notes.classList.contains('keyboard-picked-up')).toBe(false);
  });

  it('reports a failed cancel and keeps the moved layout visible', async () => {
    const notes = document.getElementById('notes-widget');
    notes.focus();

    dispatchKey(notes, ' ');
    dispatchKey(notes, 'ArrowRight');
    window.AppGridStorage.saveGridLayout.mockImplementation(() => false);
    dispatchKey(notes, 'Escape');

    expect(tiles.find(tile => tile.id === 'notes-widget').col).toBe(3);
    expect(notes.style.gridColumn).toBe('4 / span 6');
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(document.getElementById('accessibility-live-region').textContent).toMatch(/could not cancel/i);
  });

  it('follows on-screen reading order for widgets, not DOM order', () => {
    tiles = [
      { id: 'notes-widget', kind: 'widget', col: 0, row: 0, w: 6, h: 3 },
      { id: 'app-1', kind: 'app', col: 1, row: 0, w: 1, h: 1 },
      { id: 'app-2', kind: 'app', col: 0, row: 1, w: 1, h: 1 }
    ];
    window.Accessibility.refreshGrid();
    const notes = document.getElementById('notes-widget');
    const app1 = document.getElementById('app-1');
    const app2 = document.getElementById('app-2');

    notes.focus();
    dispatchKey(notes, 'ArrowRight');
    expect(document.activeElement).toBe(app1);

    dispatchKey(app2, 'Home');
    expect(document.activeElement).toBe(notes);
    expect(notes.getAttribute('aria-posinset')).toBe('1');
    expect(app1.getAttribute('aria-posinset')).toBe('2');
  });

  it('steps ArrowDown by the computed track count when a widget spans columns', () => {
    const grid = document.getElementById('app-grid');
    tiles = [{ id: 'notes-widget', kind: 'widget', col: 0, row: 0, w: 6, h: 1 }];
    grid.innerHTML =
      '<div id="notes-widget" class="notes-section grid-widget"><textarea class="note-textarea"></textarea></div>';
    // Row 0: widget (cols 0-5) then six apps. Row 1: twelve apps.
    const apps = [];
    for (let i = 0; i < 18; i++) {
      const app = document.createElement('a');
      app.id = `grid-app-${i + 1}`;
      app.href = '#';
      app.className = 'app-icon custom-app';
      app.innerHTML = `<span class="app-name">App ${i + 1}</span>`;
      grid.appendChild(app);
      apps.push(app);
    }
    const notes = document.getElementById('notes-widget');
    [notes, ...apps].forEach(el => {
      const top = apps.indexOf(el) >= 6 ? 100 : 0;
      el.getBoundingClientRect = () => ({ top, bottom: top + 80, left: 0, right: 80, width: 80, height: 80, x: 0, y: top });
    });

    const realGetComputedStyle = window.getComputedStyle.bind(window);
    const tracks = Array(12).fill('80px').join(' ');
    const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation(el => (
      el === grid ? { display: 'block', gridTemplateColumns: tracks } : realGetComputedStyle(el)
    ));
    window.Accessibility.refreshGrid();

    apps[0].focus();
    dispatchKey(apps[0], 'ArrowDown');
    spy.mockRestore();

    expect(document.activeElement).toBe(apps[12]);
  });
});

describe('Accessibility - filters and calendars', () => {
  it('reflects pressed state on todo filter pills', () => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML =
      '<button type="button" class="filter-pill active" data-filter="all"><span class="filter-label">All</span></button>' +
      '<button type="button" class="filter-pill" data-filter="pending"><span class="filter-label">Pending</span></button>';
    document.body.appendChild(wrapper);

    window.Accessibility.refreshFilterPills();

    const pills = wrapper.querySelectorAll('.filter-pill');
    expect(pills[0].getAttribute('aria-pressed')).toBe('true');
    expect(pills[1].getAttribute('aria-pressed')).toBe('false');
  });

  it('adds selected and disabled state to calendar days', () => {
    const calendar = document.getElementById('calendar-days');
    calendar.innerHTML =
      '<div class="calendar-day other-month" data-date="2026-08-31">31</div>' +
      '<div class="calendar-day selected" data-date="2026-09-22">22</div>';
    
    window.Accessibility.refreshCalendars();

    const days = calendar.querySelectorAll('.calendar-day');
    expect(calendar.getAttribute('role')).toBe('grid');
    expect(days[0].getAttribute('aria-selected')).toBe('false');
    expect(days[0].getAttribute('aria-disabled')).toBe('true');
    expect(days[0].tabIndex).toBe(-1);
    expect(days[1].getAttribute('aria-selected')).toBe('true');
    expect(days[1].getAttribute('aria-disabled')).toBe('false');
    expect(days[1].getAttribute('aria-label')).toContain('selected');
    expect(days[1].tabIndex).toBe(0);
  });

  it('appends the due-todo count to the day aria-label (issue #1195)', () => {
    const calendar = document.getElementById('calendar-days');
    calendar.innerHTML =
      '<div class="calendar-day" data-date="2026-09-17" data-due-count="3">17</div>' +
      '<div class="calendar-day" data-date="2026-09-18">18</div>';

    window.Accessibility.refreshCalendars();

    const days = calendar.querySelectorAll('.calendar-day');
    expect(days[0].getAttribute('aria-label')).toContain('3 tasks due');
    expect(days[1].getAttribute('aria-label')).not.toContain('tasks due');
  });

  it('keeps day textContent day-number-only when a due count is present (issue #1195)', () => {
    const calendar = document.getElementById('calendar-days');
    calendar.innerHTML =
      '<div class="calendar-day" data-date="2026-09-17" data-due-count="3">17' +
      '<span class="calendar-day-due" aria-hidden="true"></span></div>';

    window.Accessibility.refreshCalendars();

    const day = calendar.querySelector('.calendar-day');
    expect(day.textContent).toBe('17');
    expect(day.getAttribute('aria-label')).toContain('September');
    expect(day.getAttribute('aria-label')).toContain('3 tasks due');
  });

  it('re-applies the due-count label when data-due-count changes', async () => {
    window.Accessibility.init();
    const calendar = document.getElementById('calendar-days');
    calendar.innerHTML = '<div class="calendar-day" data-date="2026-09-17">17</div>';
    await new Promise((resolve) => setTimeout(resolve, 0));
    window.Accessibility.refreshCalendars();

    const day = calendar.querySelector('.calendar-day');
    expect(day.getAttribute('aria-label')).not.toContain('tasks due');

    day.setAttribute('data-due-count', '2');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(day.getAttribute('aria-label')).toContain('2 tasks due');
  });
});

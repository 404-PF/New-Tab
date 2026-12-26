// src/features/context-menu.js - Right-click context menu for custom and default apps

(function () {
  'use strict';

let contextTargetId = null;
let contextTargetFolderId = null;
let contextMenuInitialized = false;
const runContextMenuOnDomReady = window.onDomReady;

// Uploaded app icons are stored as data: URLs inside customApps, so cap the
// source file to keep localStorage, chrome.storage.local and the settings
// export from ballooning (issue #1139).
const MAX_THUMBNAIL_ICON_FILE_BYTES = 1024 * 1024;

// Localized user-facing message for thumbnail upload validation, mirroring
// showUploadValidation in src/data/custom-backgrounds.js.
function showThumbnailUploadMessage(key, fallback) {
  const message = window.i18n && typeof window.i18n.t === 'function'
    ? window.i18n.t(key)
    : fallback;
  if (typeof window.showToast === 'function') {
    window.showToast(message, 'error');
  } else if (typeof window.alert === 'function') {
    window.alert(message);
  }
}

function createFallbackIconSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');

  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  rect.setAttribute('x', '3');
  rect.setAttribute('y', '3');
  rect.setAttribute('width', '18');
  rect.setAttribute('height', '18');
  rect.setAttribute('rx', '2');
  rect.setAttribute('ry', '2');

  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  circle.setAttribute('cx', '8.5');
  circle.setAttribute('cy', '8.5');
  circle.setAttribute('r', '1.5');

  const polyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  polyline.setAttribute('points', '21,15 16,10 5,21');

  svg.appendChild(rect);
  svg.appendChild(circle);
  svg.appendChild(polyline);
  return svg;
}

// Fails closed: without the shared validator, no icon URL is rendered.
function getSafeContextMenuIconUrl(iconUrl) {
  if (typeof iconUrl !== 'string' || typeof window.validateIconUrl !== 'function') return '';
  return window.validateIconUrl(iconUrl) || '';
}

function setContextMenuPreviewIcon(previewIcon, iconUrl) {
  if (!previewIcon) return;

  previewIcon.textContent = '';

  const normalizedIconUrl = getSafeContextMenuIconUrl(iconUrl);
  if (!normalizedIconUrl) {
    previewIcon.appendChild(createFallbackIconSvg());
    return;
  }

  const img = document.createElement('img');
  img.alt = 'Icon';
  img.src = normalizedIconUrl;
  img.addEventListener('error', () => {
    previewIcon.textContent = '';
    previewIcon.appendChild(createFallbackIconSvg());
  }, { once: true });

  previewIcon.appendChild(img);
}

// Create context menu element
const contextMenu = document.createElement('div');
contextMenu.id = 'app-context-menu';
contextMenu.className = 'app-context-menu';
contextMenu.setAttribute('data-liquid-glass', 'icon');

// Common helper to add hover
function addHover(el) {
  el.addEventListener('mouseenter', () => el.classList.add('hover'));
  el.addEventListener('mouseleave', () => el.classList.remove('hover'));
}

// The startup applyLanguage() pass runs while settings.js is evaluated, which
// happens before this file loads — so labels set only in HTML/hardcoded text
// would stay English until the next language switch. Translate at creation
// time; the data-i18n attributes still cover later language-switch passes.
function translateLabel(key, fallback) {
  return window.i18n && window.i18n.t ? window.i18n.t(key) : fallback;
}

// App items (for custom-app)
const renameItem = document.createElement('div');
renameItem.id = 'rename-app';
renameItem.className = 'context-menu-item context-menu-app-item';
renameItem.setAttribute('data-i18n', 'renameApp');
renameItem.textContent = translateLabel('renameApp', 'Rename');
addHover(renameItem);

const editItem = document.createElement('div');
editItem.id = 'edit-app';
editItem.className = 'context-menu-item context-menu-app-item';
editItem.setAttribute('data-i18n', 'editApp');
editItem.textContent = translateLabel('editApp', 'Edit');
addHover(editItem);

const moveToFolderItem = document.createElement('div');
moveToFolderItem.id = 'move-to-folder';
moveToFolderItem.className = 'context-menu-item context-menu-app-item';
moveToFolderItem.setAttribute('data-i18n', 'moveToFolder');
moveToFolderItem.textContent = translateLabel('moveToFolder', 'Move to Folder');
addHover(moveToFolderItem);

const removeFromFolderItem = document.createElement('div');
removeFromFolderItem.id = 'remove-from-folder';
removeFromFolderItem.className = 'context-menu-item context-menu-folder-app-item';
removeFromFolderItem.setAttribute('data-i18n', 'removeFromFolder');
removeFromFolderItem.textContent = translateLabel('removeFromFolder', 'Remove from Folder');
addHover(removeFromFolderItem);

const changeThumbnailItem = document.createElement('div');
changeThumbnailItem.id = 'change-thumbnail';
changeThumbnailItem.className = 'context-menu-item context-menu-app-item';
changeThumbnailItem.setAttribute('data-i18n', 'changeThumbnail');
changeThumbnailItem.textContent = translateLabel('changeThumbnail', 'Change Thumbnail');
addHover(changeThumbnailItem);

const deleteItem = document.createElement('div');
deleteItem.id = 'delete-app';
deleteItem.className = 'context-menu-item delete-item context-menu-app-item';
deleteItem.setAttribute('data-i18n', 'deleteApp');
deleteItem.textContent = translateLabel('deleteApp', 'Delete');
addHover(deleteItem);

// Default-app items (for hideable .app-icon.default-app)
const hideDefaultItem = document.createElement('div');
hideDefaultItem.id = 'hide-default-app';
hideDefaultItem.className = 'context-menu-item context-menu-default-item';
hideDefaultItem.dataset.i18n = 'hideDefaultApp';
hideDefaultItem.textContent = translateLabel('hideDefaultApp', 'Hide from Grid');
addHover(hideDefaultItem);

// Folder items (for folder-icon)
const renameFolderItem = document.createElement('div');
renameFolderItem.id = 'rename-folder';
renameFolderItem.className = 'context-menu-item context-menu-folder-item';
renameFolderItem.setAttribute('data-i18n', 'renameFolder');
renameFolderItem.textContent = translateLabel('renameFolder', 'Rename Folder');
addHover(renameFolderItem);

const deleteFolderItem = document.createElement('div');
deleteFolderItem.id = 'delete-folder';
deleteFolderItem.className = 'context-menu-item delete-item context-menu-folder-item';
deleteFolderItem.setAttribute('data-i18n', 'deleteFolder');
deleteFolderItem.textContent = translateLabel('deleteFolder', 'Delete Folder');
addHover(deleteFolderItem);

// Grid items (for empty grid space)
const createFolderItem = document.createElement('div');
createFolderItem.id = 'create-folder';
createFolderItem.className = 'context-menu-item context-menu-grid-item';
createFolderItem.setAttribute('data-i18n', 'createFolder');
createFolderItem.textContent = translateLabel('createFolder', 'Create Folder');
addHover(createFolderItem);

const sortAlphabeticallyItem = document.createElement('div');
sortAlphabeticallyItem.id = 'sort-alphabetically';
sortAlphabeticallyItem.className = 'context-menu-item context-menu-grid-item';
sortAlphabeticallyItem.dataset.i18n = 'sortAlphabetically';
sortAlphabeticallyItem.textContent = translateLabel('sortAlphabetically', 'Sort Alphabetically');
addHover(sortAlphabeticallyItem);

// Tile size picker: a 6x6 grid of cells, each applying that size to the tile.
// The toggle row is the keyboard entry point (Enter moves focus into the grid);
// focusing or hovering a cell previews every size up to it in the readout.
const sizePickerItem = document.createElement('div');
sizePickerItem.id = 'tile-size-picker';
sizePickerItem.className = 'context-menu-tile-item context-menu-size-picker';
const sizeToggleItem = document.createElement('div');
sizeToggleItem.id = 'tile-size-toggle';
sizeToggleItem.className = 'context-menu-item context-menu-size-toggle';
const sizeLabel = document.createElement('span');
sizeLabel.textContent = translateLabel('size', 'Size') + ' ';
const sizeReadout = document.createElement('span');
sizeReadout.className = 'context-menu-size-readout';
sizeReadout.textContent = '1 × 1';
sizeToggleItem.appendChild(sizeLabel);
sizeToggleItem.appendChild(sizeReadout);
const sizeGrid = document.createElement('div');
sizeGrid.className = 'context-menu-size-grid';
const SIZE_PICKER_MAX = 6;

function highlightTileSize(width, height) {
  sizeReadout.textContent = `${width} × ${height}`;
  sizeGrid.querySelectorAll('.context-menu-size-cell').forEach(cell => {
    const active = Number(cell.dataset.w) <= width && Number(cell.dataset.h) <= height;
    cell.classList.toggle('active', active);
  });
}

function getCurrentTileSize(id) {
  const tiles = id && window.AppGridStorage && typeof window.AppGridStorage.loadGridLayout === 'function'
    ? window.AppGridStorage.loadGridLayout()
    : [];
  const tile = tiles.find(item => item.id === id);
  return tile ? { w: tile.w, h: tile.h } : { w: 1, h: 1 };
}

for (let height = 1; height <= SIZE_PICKER_MAX; height++) {
  for (let width = 1; width <= SIZE_PICKER_MAX; width++) {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'context-menu-size-cell';
    cell.dataset.w = String(width);
    cell.dataset.h = String(height);
    cell.setAttribute('aria-label', `${width} × ${height}`);
    cell.addEventListener('mouseenter', () => highlightTileSize(width, height));
    cell.addEventListener('focus', () => highlightTileSize(width, height));
    cell.addEventListener('click', () => applyTileSize(width, height));
    sizeGrid.appendChild(cell);
  }
}
sizeGrid.addEventListener('mouseleave', () => highlightTileSize(1, 1));
sizeToggleItem.addEventListener('click', () => {
  const { w, h } = getCurrentTileSize(contextTargetId);
  highlightTileSize(w, h);
  sizeGrid.querySelector(`.context-menu-size-cell[data-w="${w}"][data-h="${h}"]`)?.focus({ preventScroll: true });
});
sizePickerItem.appendChild(sizeToggleItem);
sizePickerItem.appendChild(sizeGrid);

function applyTileSize(width, height) {
  const targetId = contextTargetId;
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
  contextTargetId = null;
  contextTargetFolderId = null;
  if (targetId && typeof window.setGridTileSize === 'function') {
    window.setGridTileSize(targetId, width, height);
  }
}

contextMenu.appendChild(renameItem);
contextMenu.appendChild(editItem);
contextMenu.appendChild(moveToFolderItem);
contextMenu.appendChild(removeFromFolderItem);
contextMenu.appendChild(changeThumbnailItem);
contextMenu.appendChild(deleteItem);
contextMenu.appendChild(hideDefaultItem);
contextMenu.appendChild(renameFolderItem);
contextMenu.appendChild(deleteFolderItem);
contextMenu.appendChild(sizePickerItem);
contextMenu.appendChild(createFolderItem);
contextMenu.appendChild(sortAlphabeticallyItem);
document.body.appendChild(contextMenu);

// Track which context triggered the menu
let contextMenuTrigger = null; // 'custom-app', 'default-app', 'folder-icon', 'grid'

// Helper to show/hide context menu sections
function setContextMenuItems(trigger) {
  contextMenuTrigger = trigger;
  const appItems = contextMenu.querySelectorAll('.context-menu-app-item');
  const defaultAppItems = contextMenu.querySelectorAll('.context-menu-default-item');
  const folderAppItems = contextMenu.querySelectorAll('.context-menu-folder-app-item');
  const folderItems = contextMenu.querySelectorAll('.context-menu-folder-item');
  const gridItems = contextMenu.querySelectorAll('.context-menu-grid-item');

  appItems.forEach(el => el.style.display = 'none');
  defaultAppItems.forEach(el => el.style.display = 'none');
  folderAppItems.forEach(el => el.style.display = 'none');
  folderItems.forEach(el => el.style.display = 'none');
  gridItems.forEach(el => el.style.display = 'none');

  if (trigger === 'custom-app') {
    appItems.forEach(el => el.style.display = 'block');
  } else if (trigger === 'default-app') {
    defaultAppItems.forEach(el => el.style.display = 'block');
    // Visible hideable built-ins can also be moved into folders (issue #1010).
    moveToFolderItem.style.display = 'block';
  } else if (trigger === 'folder-app') {
    folderAppItems.forEach(el => el.style.display = 'block');
  } else if (trigger === 'folder-icon') {
    folderItems.forEach(el => el.style.display = 'block');
  } else if (trigger === 'grid') {
    gridItems.forEach(el => el.style.display = 'block');
  }

  if (trigger === 'custom-app' || trigger === 'default-app' || trigger === 'folder-icon') {
    sizePickerItem.style.display = 'block';
  } else {
    sizePickerItem.style.display = 'none';
  }
}

function positionContextMenu(e) {
  let left = e.pageX;
  let top = e.pageY;

  contextMenu.style.display = 'block';
  const menuWidth = contextMenu.offsetWidth;
  const menuHeight = contextMenu.offsetHeight;

  if (left + menuWidth > window.innerWidth) {
    left = window.innerWidth - menuWidth - 10;
  }

  if (top + menuHeight > window.innerHeight) {
    top = window.innerHeight - menuHeight - 10;
  }

  contextMenu.style.left = left + 'px';
  contextMenu.style.top = top + 'px';
  document.body.classList.add('context-menu-open');
}

function openContextMenu(e, targetId, trigger) {
  e.preventDefault();
  contextTargetId = targetId;
  setContextMenuItems(trigger);
  positionContextMenu(e);
}

// Right-click to show context menu
document.addEventListener('contextmenu', function (e) {
  const customAppIcon = e.target.closest('.app-icon.custom-app');
  const folderIcon = e.target.closest('.app-icon.folder-icon');
  const appGrid = e.target.closest('#app-grid');
  const folderPopup = e.target.closest('#folder-popup-apps');
  // Right-click on an app inside the folder popup. Built-in tiles carry the
  // default-app class and popup- prefixed ids, so match either app class
  // (issue #1010).
  const popupAppIcon = folderPopup
    ? e.target.closest('.app-icon.custom-app, .app-icon.default-app')
    : null;
  const defaultAppIcon = e.target.closest('.app-icon.default-app');

  // Right-click on a custom or built-in app inside the folder popup
  if (folderPopup && popupAppIcon) {
    e.preventDefault();
    contextTargetId = popupAppIcon.id.replace(/^popup-/, '');
    contextTargetFolderId = window.AppFolders ? window.AppFolders.currentFolderId : null;
    setContextMenuItems('folder-app');
    // Custom apps inside a folder can edit their URL in place too (issue #1082).
    if (popupAppIcon.classList.contains('custom-app')) {
      editItem.style.display = 'block';
    }
    positionContextMenu(e);
    return;
  }

  if (customAppIcon) {
    openContextMenu(e, customAppIcon.id, 'custom-app');
    return;
  }

  // Right-click on a hideable built-in app. Settings is the guaranteed
  // restore path, so it never gets this menu.
  if (defaultAppIcon && !customAppIcon && !folderIcon) {
    e.preventDefault();
  }
  if (defaultAppIcon && window.AppGridState.canHideDefaultApp(defaultAppIcon.id)) {
    openContextMenu(e, defaultAppIcon.id, 'default-app');
    return;
  }

  if (folderIcon) {
    openContextMenu(e, folderIcon.id, 'folder-icon');
    return;
  }

  if (e.target.closest('.grid-widget')) {
    e.preventDefault();
    return;
  }
  if (appGrid && !e.target.closest('.app-icon')) {
    openContextMenu(e, null, 'grid');
    return;
  }
});

// Hide context menu when clicking elsewhere
document.addEventListener('click', function (e) {
  if (!contextMenu.contains(e.target) && e.button !== 2) {
    contextMenu.style.display = 'none';
    document.body.classList.remove('context-menu-open');
    contextTargetId = null;
    contextTargetFolderId = null;
  }
});

// Returns the custom app targeted by the menu, or null if the trigger is not allowed
function findContextCustomApp(allowedTriggers) {
  if (!allowedTriggers.includes(contextMenuTrigger)) return null;
  if (!contextTargetId) return null;
  const apps = window.AppGridState.getCustomApps();
  return apps.find(app => app.id === contextTargetId) || null;
}

// Rename functionality
document.getElementById('rename-app').addEventListener('click', function () {
  const currentApp = findContextCustomApp(['custom-app']);
  if (!currentApp) return;

  const renameInput = document.getElementById('rename-app-input');
  const renameModal = document.getElementById('rename-app-modal');
  const missingElements = getMissingElementIds({
    'rename-app-input': renameInput,
    'rename-app-modal': renameModal
  });

  if (missingElements) {
    console.warn('Context menu rename action elements were not found:', missingElements.join(', '));
    return;
  }

  // Store the app id for the modal handler
  window.renameAppId = contextTargetId;
  
  // Set the current name in the input
  renameInput.value = currentApp.name;
  
  // Show the rename modal
  renameModal.classList.add('modal-open');
  
  // Focus the input
  setTimeout(() => {
    const activeRenameInput = document.getElementById('rename-app-input');
    if (!activeRenameInput) return;
    activeRenameInput.focus();
    activeRenameInput.select();
  }, 100);
  
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

// Edit URL — opens the Add App modal prefilled with this app's URL and
// saves the change in place (issue #1082). Also offered for custom apps
// inside a folder popup, where the folder UI picks up the new URL/icon.
document.getElementById('edit-app').addEventListener('click', function () {
  const currentApp = findContextCustomApp(['custom-app', 'folder-app']);
  if (!currentApp) return;
  // The folder popup (z-index 9000) would cover the Add App modal (1001).
  if (contextMenuTrigger === 'folder-app' && window.AppFolders &&
      typeof window.AppFolders.closeFolderPopup === 'function') {
    window.AppFolders.closeFolderPopup();
  }
  if (typeof window.openAddAppModal === 'function') {
    window.openAddAppModal(currentApp);
  }
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

// Remove from Folder
document.getElementById('remove-from-folder').addEventListener('click', function () {
  if (contextMenuTrigger !== 'folder-app') return;
  if (!contextTargetId) return;
  const folderId = contextTargetFolderId;
  if (folderId) {
    const removed = window.AppGridState.removeAppFromFolder(folderId, contextTargetId);
    // Only patch the UI when the write persisted (mirrors app-folders.js /
    // drag-drop.js): on failure storage still holds the app inside the
    // folder, so re-adding its tile would show it in both places (#1137).
    // The failed write already surfaces the shared appGridSaveError toast
    // through the bridge's storageBridgeWriteError listener.
    if (removed) {
      if (window.AppFolders) {
        window.AppFolders.renderFolderAppsInPopup();
        // The stacked preview on the folder tile must drop the removed app too.
        if (typeof window.AppFolders.refreshFolderUI === 'function') {
          window.AppFolders.refreshFolderUI(folderId);
        }
      }
      if (typeof window.addAppIcon === 'function') window.addAppIcon(contextTargetId);
    }
  }
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

// Async half of #1137: chrome.storage can reject the folder write through
// runtime.lastError after removeAppFromFolder already returned true, so the
// success-path patch above has already put the tile back on the grid. The
// bridge dispatches storageBridgeWriteError before rolling its cache back —
// wait a macrotask for that rollback, then re-sync the folder popup/tile and
// drop any grid icon storage again reports as foldered, so grid and folder
// agree without a reload. The same pass covers the other appFolders writes:
// a rejected create-folder leaves its freshly inserted tile orphaned, and the
// folders that lost a duplicate tile are refreshed by id so a popup that
// closed or switched folders before the timer ran cannot leave them stale.
window.addEventListener('storageBridgeWriteError', function (event) {
  const key = event && event.detail ? event.detail.key : null;
  if (key !== 'appFolders' && key !== 'appOrder') return;
  setTimeout(function () {
    const folders = window.AppGridState && typeof window.AppGridState.getFolders === 'function'
      ? window.AppGridState.getFolders()
      : null;
    const affectedFolderIds = [];
    if (folders && typeof window.removeAppIcon === 'function') {
      folders.forEach(function (folder) {
        if (!Array.isArray(folder.apps)) return;
        let droppedDuplicate = false;
        folder.apps.forEach(function (appId) {
          // removeAppIcon only detaches grid children, so a stray element that
          // merely reuses the app id is left alone.
          if (document.getElementById(appId)) {
            window.removeAppIcon(appId);
            droppedDuplicate = true;
          }
        });
        // The success path already refreshed this tile as if the app had
        // left; remember it so the rollback repaints the stacked preview even
        // when the popup closed or another folder opened before this timer.
        if (droppedDuplicate) affectedFolderIds.push(folder.id);
      });
    }
    // A rejected create-folder write rolls storage back after
    // addFolderIconToGrid already inserted the tile: drop the orphan icon so
    // the grid never shows a folder storage no longer knows about.
    const ghostFolderIds = [];
    if (folders) {
      document.querySelectorAll('#app-grid .folder-icon').forEach(function (icon) {
        const stillExists = folders.some(function (folder) { return folder.id === icon.id; });
        if (!stillExists) {
          icon.remove();
          ghostFolderIds.push(icon.id);
        }
      });
    }
    // The paired appOrder write can succeed while appFolders fails, so the
    // removed folder's id can survive in appOrder: the ghost would consume an
    // Alt+N slot and resolve to a folder storage no longer knows about until
    // reload. Drop it with its tile and resync the on-tile shortcut badges.
    if (ghostFolderIds.length && window.AppGridState &&
        typeof window.AppGridState.getOrder === 'function' &&
        typeof window.AppGridState.updateOrder === 'function') {
      const order = window.AppGridState.getOrder();
      const ghostsInOrder = Array.isArray(order)
        ? ghostFolderIds.filter(function (id) { return order.indexOf(id) !== -1; })
        : [];
      if (ghostsInOrder.length) {
        const cleanedOrder = window.AppGridState.updateOrder(function (currentOrder) {
          return currentOrder.filter(function (id) { return ghostsInOrder.indexOf(id) === -1; });
        });
        if (cleanedOrder && window.Shortcuts &&
            typeof window.Shortcuts.refreshAppShortcutBadges === 'function') {
          window.Shortcuts.refreshAppShortcutBadges();
        }
      }
    }
    // Removing the ghost shifts the grid layout, and #new-app's trailing cell
    // was placed while the ghost still occupied a slot.
    if (ghostFolderIds.length && typeof window.applyGridPlacement === 'function') {
      window.applyGridPlacement();
    }
    if (window.AppFolders) {
      // Inverse of the ghost pass: a rejected folder deletion rolls appFolders
      // back after the success path already dropped the folder tile and put
      // its apps back on the grid, and the duplicate pass above then removed
      // those app tiles again. Recreate any tile storage knows about but the
      // grid lost so the folder and its apps stay reachable without a reload.
      if (folders && typeof window.AppFolders.addFolderIconToGrid === 'function') {
        folders.forEach(function (folder) {
          if (!document.getElementById(folder.id)) {
            const order = window.AppGridState && typeof window.AppGridState.getOrder === 'function'
              ? window.AppGridState.getOrder()
              : null;
            if (Array.isArray(order) && !order.includes(folder.id) &&
                typeof window.AppGridState.updateOrder === 'function') {
              const savedOrder = window.AppGridState.updateOrder(function (currentOrder) {
                const appIndex = Array.isArray(folder.apps)
                  ? folder.apps.findIndex(function (appId) { return currentOrder.includes(appId); })
                  : -1;
                currentOrder.splice(appIndex === -1 ? currentOrder.length : appIndex, 0, folder.id);
                return currentOrder;
              });
              if (savedOrder && window.Shortcuts &&
                  typeof window.Shortcuts.refreshAppShortcutBadges === 'function') {
                window.Shortcuts.refreshAppShortcutBadges();
              }
            }
            window.AppFolders.addFolderIconToGrid(folder);
          }
        });
      }
      // Refresh the folders that actually lost a duplicate tile first, then
      // re-sync whatever popup is open so its title and contents stay paired.
      if (typeof window.AppFolders.refreshFolderUI === 'function') {
        affectedFolderIds.forEach(function (folderId) {
          window.AppFolders.refreshFolderUI(folderId);
        });
        // A rejected rename repainted the tile with the optimistic name before
        // storage rolled back. A rename from the grid/context menu has no
        // currentFolderId for the popup refresh below, so repaint any tile whose
        // name disagrees with the rolled-back value storage now holds.
        if (folders) {
          folders.forEach(function (folder) {
            const tile = document.getElementById(folder.id);
            const nameEl = tile && tile.querySelector('.app-name');
            if (nameEl && nameEl.textContent !== folder.name) {
              window.AppFolders.refreshFolderUI(folder.id);
            }
          });
        }
      }
      if (typeof window.AppFolders.renderFolderAppsInPopup === 'function') {
        window.AppFolders.renderFolderAppsInPopup();
      }
      if (typeof window.AppFolders.refreshFolderUI === 'function') {
        window.AppFolders.refreshFolderUI();
      }
    }
  });
});

// Move to Folder
document.getElementById('move-to-folder').addEventListener('click', function () {
  if (contextMenuTrigger !== 'custom-app' && contextMenuTrigger !== 'default-app') return;
  if (!contextTargetId) return;
  if (window.AppFolders) {
    window.AppFolders.showMoveToFolderSelector(contextTargetId);
  }
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

// Rename Folder
document.getElementById('rename-folder').addEventListener('click', function () {
  if (contextMenuTrigger !== 'folder-icon') return;
  if (!contextTargetId) return;
  if (window.AppFolders) {
    window.AppFolders.promptRenameFolder(contextTargetId);
  }
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

// Delete Folder
document.getElementById('delete-folder').addEventListener('click', function () {
  if (contextMenuTrigger !== 'folder-icon') return;
  if (!contextTargetId) return;
  if (window.AppFolders) {
    window.AppFolders.promptDeleteFolder(contextTargetId);
  }
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

// Create Folder
document.getElementById('create-folder').addEventListener('click', function () {
  if (contextMenuTrigger !== 'grid') return;
  if (window.AppFolders) {
    window.AppFolders.promptCreateFolder();
  }
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

// Sort Alphabetically
document.getElementById('sort-alphabetically').addEventListener('click', function () {
  if (contextMenuTrigger !== 'grid') return;
  const sortable = window.AppGridState && typeof window.AppGridState.sortAlphabetically === 'function';
  if (sortable && window.AppGridState.sortAlphabetically()) {
    if (typeof window.syncAppGridOrder === 'function') window.syncAppGridOrder();
  }
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

// Hide a built-in app from the grid (restorable via Settings > Apps)
document.getElementById('hide-default-app').addEventListener('click', function () {
  if (contextMenuTrigger !== 'default-app') return;
  if (!contextTargetId) return;
  if (window.AppGridState.hideDefaultApp(contextTargetId)) {
    if (typeof window.removeAppIcon === 'function') window.removeAppIcon(contextTargetId);
    if (typeof window.renderDefaultAppVisibilityList === 'function') window.renderDefaultAppVisibilityList();
    if (window.AppFolders && typeof window.AppFolders.refreshFolderUI === 'function') {
      const folder = window.AppGridState.getFolderContainingApp(contextTargetId);
      if (folder) window.AppFolders.refreshFolderUI(folder.id);
    }
  }
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

function initRenameModalHandlers() {
  const renameModal = document.getElementById('rename-app-modal');
  const renameInput = document.getElementById('rename-app-input');
  const renameCancel = document.getElementById('rename-app-cancel');
  const renameConfirm = document.getElementById('rename-app-confirm');
  const missingElements = getMissingElementIds({
    'rename-app-modal': renameModal,
    'rename-app-input': renameInput,
    'rename-app-cancel': renameCancel,
    'rename-app-confirm': renameConfirm
  });

  if (missingElements) {
    console.warn('Context menu rename modal elements were not found:', missingElements.join(', '));
    return false;
  }

  // Close modal on cancel button
  renameCancel.addEventListener('click', function() {
    renameModal.classList.remove('modal-open');
    window.renameAppId = null;
  });
  
  // Close modal on confirm
  renameConfirm.addEventListener('click', function() {
    const newName = renameInput.value.trim();
    if (newName && window.renameAppId) {
      const renamed = window.AppGridState.renameApp(window.renameAppId, newName);
      if (renamed && typeof window.renameAppIcon === 'function') {
        window.renameAppIcon(window.renameAppId, newName);
      }
    }
    renameModal.classList.remove('modal-open');
    window.renameAppId = null;
  });
  
  // Close modal on Enter key in input
  renameInput.addEventListener('keypress', function(e) {
    if (e.key === 'Enter') {
      renameConfirm.click();
    }
  });
  
  // Close modal on backdrop click
  renameModal.addEventListener('click', function(e) {
    if (e.target === renameModal) {
      renameModal.classList.remove('modal-open');
      window.renameAppId = null;
    }
  });

  return true;
}

// Change thumbnail functionality
document.getElementById('change-thumbnail').addEventListener('click', function () {
  const currentApp = findContextCustomApp(['custom-app']);
  if (!currentApp) return;

  const thumbnailInput = document.getElementById('thumbnail-app-input');
  const thumbnailModal = document.getElementById('thumbnail-app-modal');
  const previewIcon = document.getElementById('thumbnail-preview-icon');
  const previewName = document.getElementById('thumbnail-preview-name');
  const missingElements = getMissingElementIds({
    'thumbnail-app-input': thumbnailInput,
    'thumbnail-app-modal': thumbnailModal
  });

  if (missingElements) {
    console.warn('Context menu thumbnail action elements were not found:', missingElements.join(', '));
    return;
  }

  // Store the app id for the modal handler
  window.thumbnailAppId = contextTargetId;
  
  // Set the current icon URL in the input
  thumbnailInput.value = currentApp.icon || '';
  
  // Update the preview
  setContextMenuPreviewIcon(previewIcon, currentApp.icon);
  if (previewName) previewName.textContent = currentApp.name;
  
  // Show the thumbnail modal
  thumbnailModal.classList.add('modal-open');
  
  // Focus the input
  setTimeout(() => {
    const activeThumbnailInput = document.getElementById('thumbnail-app-input');
    if (activeThumbnailInput) activeThumbnailInput.focus();
  }, 100);
  
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

function initThumbnailModalHandlers() {
  const thumbnailModal = document.getElementById('thumbnail-app-modal');
  const thumbnailInput = document.getElementById('thumbnail-app-input');
  const thumbnailCancel = document.getElementById('thumbnail-app-cancel');
  const thumbnailConfirm = document.getElementById('thumbnail-app-confirm');
  const thumbnailUpload = document.getElementById('thumbnail-app-upload');
  const thumbnailFileInput = document.getElementById('thumbnail-app-file-input');
  const missingElements = getMissingElementIds({
    'thumbnail-app-modal': thumbnailModal,
    'thumbnail-app-input': thumbnailInput,
    'thumbnail-app-cancel': thumbnailCancel,
    'thumbnail-app-confirm': thumbnailConfirm,
    'thumbnail-app-upload': thumbnailUpload,
    'thumbnail-app-file-input': thumbnailFileInput
  });

  if (missingElements) {
    console.warn('Context menu thumbnail modal elements were not found:', missingElements.join(', '));
    return false;
  }

  function closeThumbnailModal() {
    thumbnailModal.classList.remove('modal-open');
    window.thumbnailAppId = null;
  }

  // Close modal on cancel button
  thumbnailCancel.addEventListener('click', closeThumbnailModal);

  // Update preview when input changes
  thumbnailInput.addEventListener('input', function() {
    const iconUrl = this.value.trim();
    const previewIcon = document.getElementById('thumbnail-preview-icon');
    setContextMenuPreviewIcon(previewIcon, iconUrl);
  });

  // Upload a local image file as the app icon (issue #1139). The data URL is
  // written back through the text input, so the existing input listener,
  // preview and confirm handler stay the single save path.
  thumbnailUpload.addEventListener('click', function() {
    thumbnailFileInput.click();
  });

  thumbnailFileInput.addEventListener('change', function() {
    const file = this.files && this.files[0];
    // Clear so picking the same file again re-fires the change event.
    this.value = '';
    if (!file) return;

    if (!file.type || !file.type.startsWith('image/')) {
      // Context-free string already localized for the custom background picker.
      showThumbnailUploadMessage('customBgSelectImage', 'Please select an image file.');
      return;
    }

    if (file.size > MAX_THUMBNAIL_ICON_FILE_BYTES) {
      showThumbnailUploadMessage(
        'thumbnailImageTooLarge',
        'This image is too large. Please choose an image smaller than 1 MB.'
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = function() {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const safeIcon = typeof window.validateIconUrl === 'function'
        ? window.validateIconUrl(dataUrl)
        : dataUrl;
      if (!safeIcon) {
        console.warn('Rejected uploaded thumbnail icon:', dataUrl.slice(0, 64));
        return;
      }
      thumbnailInput.value = safeIcon;
      thumbnailInput.dispatchEvent(new Event('input', { bubbles: true }));
    };
    reader.onerror = function() {
      showThumbnailUploadMessage('customBgProcessError', 'Failed to process the file. Please try a different file.');
    };
    reader.readAsDataURL(file);
  });

  // Close modal on confirm
  thumbnailConfirm.addEventListener('click', function() {
    const newIcon = thumbnailInput.value.trim();
    if (newIcon && window.thumbnailAppId) {
      try {
        const updated = window.AppGridState.updateThumbnail(window.thumbnailAppId, newIcon);
        if (updated && typeof window.updateAppIcon === 'function') {
          window.updateAppIcon(window.thumbnailAppId, newIcon);
        }
      } catch (e) {
        console.error('Failed to update custom app thumbnail:', e);
      }
    }
    closeThumbnailModal();
  });
  
  // Close modal on Enter key in input
  thumbnailInput.addEventListener('keypress', function(e) {
    if (e.key === 'Enter') {
      thumbnailConfirm.click();
    }
  });
  
  // Close modal on backdrop click
  thumbnailModal.addEventListener('click', function(e) {
    if (e.target === thumbnailModal) {
      closeThumbnailModal();
    }
  });

  return true;
}

// Delete functionality
document.getElementById('delete-app').addEventListener('click', function () {
  const currentApp = findContextCustomApp(['custom-app']);
  if (!currentApp) return;

  const deleteModal = document.getElementById('delete-app-modal');
  const previewIcon = document.getElementById('delete-preview-icon');
  const previewName = document.getElementById('delete-preview-name');
  const missingElements = getMissingElementIds({
    'delete-app-modal': deleteModal
  });

  if (missingElements) {
    console.warn('Context menu delete action elements were not found:', missingElements.join(', '));
    return;
  }

  // Store the app id for the modal handler
  window.deleteAppId = contextTargetId;
  
  // Update the delete preview
  setContextMenuPreviewIcon(previewIcon, currentApp.icon);
  if (previewName) previewName.textContent = currentApp.name;
  
  // Show the delete modal
  deleteModal.classList.add('modal-open');
  
  contextMenu.style.display = 'none';
  document.body.classList.remove('context-menu-open');
});

function initDeleteModalHandlers() {
  const deleteModal = document.getElementById('delete-app-modal');
  const deleteCancel = document.getElementById('delete-app-cancel');
  const deleteConfirm = document.getElementById('delete-app-confirm');
  const missingElements = getMissingElementIds({
    'delete-app-modal': deleteModal,
    'delete-app-cancel': deleteCancel,
    'delete-app-confirm': deleteConfirm
  });

  if (missingElements) {
    console.warn('Context menu delete modal elements were not found:', missingElements.join(', '));
    return false;
  }

  // Close modal on cancel button
  deleteCancel.addEventListener('click', function() {
    deleteModal.classList.remove('modal-open');
    window.deleteAppId = null;
  });
  
  // Delete on confirm
  deleteConfirm.addEventListener('click', function() {
    if (window.deleteAppId) {
      const deleted = window.AppGridState.deleteApp(window.deleteAppId);
      if (deleted && typeof window.removeAppIcon === 'function') {
        window.removeAppIcon(window.deleteAppId);
      }
    }
    deleteModal.classList.remove('modal-open');
    window.deleteAppId = null;
  });
  
  // Close modal on backdrop click
  deleteModal.addEventListener('click', function(e) {
    if (e.target === deleteModal) {
      deleteModal.classList.remove('modal-open');
      window.deleteAppId = null;
    }
  });

  return true;
}

function initContextMenu() {
  const renameReady = initRenameModalHandlers();
  const thumbnailReady = initThumbnailModalHandlers();
  const deleteReady = initDeleteModalHandlers();

  if (renameReady && thumbnailReady && deleteReady) {
    contextMenuInitialized = true;
    return true;
  }

  return false;
}

const getMissingElementIds = (elementsById) => {
  const missing = Object.keys(elementsById).filter((id) => !elementsById[id]);
  return missing.length > 0 ? missing : null;
};

// Initialize modal ids
window.renameAppId = null;
window.thumbnailAppId = null;
window.deleteAppId = null;
window.clearContextMenuFolderState = function () {
  contextTargetFolderId = null;
};

window.addEventListener('contextMenuClose', function () {
  contextTargetId = null;
  contextTargetFolderId = null;
});

runContextMenuOnDomReady(() => {
  if (contextMenuInitialized) {
    return;
  }

  initContextMenu();
});

})();

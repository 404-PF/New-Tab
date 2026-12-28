(function () {
  'use strict';

  let currentFolderId = null;
  let moveToFolderAppId = null;
  const escapeHtml = window.escapeHtml;
  const FOLDER_SUBGRID_SLOTS = 9;

  function getFolders() {
    return window.AppGridState.getFolders();
  }

  function getFolder(id) {
    return getFolders().find(f => f.id === id);
  }

  // Built-in status comes from trusted built-in IDs, not the stored className,
  // which imported custom records may carry as 'default-app'. A custom record
  // sharing a built-in ID overrides it in getFolderAppData, so it is not built-in.
  function isBuiltInApp(app) {
    return (window.defaultApps || []).some(d => d.id === app.id) &&
      !window.AppGridState.getCustomApps().some(custom => custom.id === app.id);
  }

  function getFolderAppData(folder) {
    if (!folder || !Array.isArray(folder.apps)) return [];
    const customApps = window.AppGridState.getCustomApps();
    // Hidden built-ins stay listed in folder.apps (so restoring puts them
    // back in place) but are not shown in the folder preview or popup.
    const hiddenIds = new Set(window.AppGridState.getHiddenDefaultApps?.() || []);
    const defaultApps = (window.defaultApps || []).filter(app => !hiddenIds.has(app.id));
    const allApps = [...defaultApps, ...customApps];
    const appMap = Object.fromEntries(allApps.map(a => [a.id, a]));
    return folder.apps.map(id => appMap[id]).filter(Boolean);
  }

  function buildStackedPreviewHtml(folder) {
    const apps = getFolderAppData(folder);
    const count = apps.length;

    if (count === 0) {
      return '<div class="icon folder-icon-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg></div>';
    }

    const previews = apps.slice(0, 3).map((app, i) => {
      const safeIconUrl = window.getAppIconSrc(app);
      const offsetX = i * 3;
      const offsetY = i * 3;
      const size = count === 1 ? '100%' : '70%';
      const zIndex = 3 - i;
      const builtInClass = isBuiltInApp(app) ? ' default-app-icon' : '';
      return `<img src="${escapeHtml(safeIconUrl || '')}" alt="" class="folder-preview-icon${builtInClass}" data-app-icon style="position:absolute;top:${offsetY}px;left:${offsetX}px;width:${size};height:${size};object-fit:contain;border-radius:4px;z-index:${zIndex}">`;
    }).join('');

    const badge = count > 3 ? `<span class="folder-count-badge">+${count - 3}</span>` : '';

    return `<div class="icon folder-icon-preview" style="position:relative;overflow:hidden">${previews}${badge}${buildSubGridHtml(apps)}</div>`;
  }

  // Shown instead of the stacked preview when the folder tile spans more than
  // one cell (see .app-icon.folder-icon.is-sized). The last slot becomes a
  // "+N" cell when apps overflow, and clicking the tile opens the popup.
  function buildSubGridHtml(apps) {
    const overflow = apps.length > FOLDER_SUBGRID_SLOTS;
    const shown = overflow ? apps.slice(0, FOLDER_SUBGRID_SLOTS - 1) : apps;
    const icons = shown.map(app => {
      const safeIconUrl = window.getAppIconSrc(app);
      const builtInClass = isBuiltInApp(app) ? ' default-app-icon' : '';
      return `<img src="${escapeHtml(safeIconUrl || '')}" alt="" class="folder-sub-icon${builtInClass}" loading="lazy" data-app-icon>`;
    }).join('');
    const more = overflow ? `<span class="folder-sub-more">+${apps.length - shown.length}</span>` : '';
    return `<div class="folder-subgrid">${icons}${more}</div>`;
  }

  function createFolderIconElement(folder) {
    const a = document.createElement('a');
    a.href = '#';
    a.className = 'app-icon folder-icon';
    a.id = folder.id;
    a.draggable = false;

    // Folders occupy a positional Alt+1..9 slot; surface it like app tiles.
    const shortcutCombo = window.Shortcuts && typeof window.Shortcuts.getAppShortcutForId === 'function'
      ? window.Shortcuts.getAppShortcutForId(folder.id)
      : null;
    const labeledTitle = shortcutCombo ? folder.name + ' (' + shortcutCombo + ')' : folder.name;
    a.title = labeledTitle;
    a.setAttribute('aria-label', labeledTitle);

    const badgeHtml = shortcutCombo ? `<span class="app-shortcut-badge">${escapeHtml(shortcutCombo)}</span>` : '';
    a.innerHTML = buildStackedPreviewHtml(folder) + `<span class="app-name">${escapeHtml(folder.name)}</span>`;
    // Mount on the shared .icon wrapper so empty folders (.folder-icon-empty)
    // show the badge too, matching refreshAppShortcutBadges.
    const iconWrap = a.querySelector('.icon');
    if (iconWrap && badgeHtml) iconWrap.insertAdjacentHTML('beforeend', badgeHtml);

    a.addEventListener('click', function (e) {
      e.preventDefault();
      openFolderPopup(folder.id);
    });

    a.addEventListener('dblclick', function (e) {
      e.preventDefault();
      promptRenameFolder(folder.id);
    });

    return a;
  }

  function openFolderPopup(folderId) {
    const folder = getFolder(folderId);
    if (!folder) return;

    currentFolderId = folderId;
    const popup = document.getElementById('folder-popup');
    const title = document.getElementById('folder-popup-title');
    const grid = document.getElementById('folder-popup-apps');

    if (!popup || !title || !grid) return;

    title.textContent = folder.name;
    renderFolderContents(folder, grid);
    popup.style.display = 'flex';
    document.body.classList.add('folder-popup-open');
  }

  function closeFolderPopup() {
    const popup = document.getElementById('folder-popup');
    if (popup) popup.style.display = 'none';
    document.body.classList.remove('folder-popup-open');
    currentFolderId = null;
    if (window.clearContextMenuFolderState) window.clearContextMenuFolderState();
  }

  function renderFolderAppsInPopup() {
    if (!currentFolderId) return;
    const folder = getFolder(currentFolderId);
    if (!folder) return;
    const grid = document.getElementById('folder-popup-apps');
    if (!grid) return;
    renderFolderContents(folder, grid);
  }

  /**
   * Renders folder app links while validating URLs again at the DOM sink.
   * Invalid or bypassed app records fail closed to '#'.
   * @param {object} folder Folder whose apps should be rendered.
   * @param {HTMLElement} grid Container for the rendered app links.
   * @returns {void}
   */
  function renderFolderContents(folder, grid) {
    grid.innerHTML = '';
    const apps = getFolderAppData(folder);

    if (apps.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'folder-popup-empty';
      empty.setAttribute('data-i18n', 'folderEmpty');
      empty.textContent = window.translate('folderEmpty', 'This folder is empty');
      grid.appendChild(empty);
      return;
    }

    const openInNewTab = window.readDefaultOnFlag('openAppsInNewTab');

    apps.forEach(app => {
      const displayName = window.AppGridState.getAppDisplayName(app);
      const a = document.createElement('a');
      window.applyAppLinkAttributes(a, app.url, openInNewTab);
      a.className = 'app-icon ' + (isBuiltInApp(app) ? 'default-app' : 'custom-app');
      a.id = 'popup-' + app.id;
      a.draggable = true;
      a.title = displayName;

      const safeIconUrl = window.getAppIconSrc(app);
      a.innerHTML = `<div class="icon"><img src="${window.escapeHtml(safeIconUrl)}" alt="${window.escapeHtml(displayName)}" data-app-icon></div><span class="app-name">${window.escapeHtml(displayName)}</span>`;

      grid.appendChild(a);
    });
  }

  function promptRenameFolder(folderId) {
    const folder = getFolder(folderId);
    if (!folder) return;

    const newName = prompt(window.translate('renameFolderPrompt', 'Enter new folder name:'), folder.name);
    if (newName && newName.trim()) {
      if (window.AppGridState.renameFolder(folderId, newName.trim())) {
        refreshFolderUI(folderId);
      }
    }
  }

  function getAppGrid() {
    return document.getElementById('app-grid');
  }

  function getAddAppElement() {
    return document.getElementById('new-app');
  }

  function addFolderIconToGrid(folder) {
    const appGrid = getAppGrid();
    const addApp = getAddAppElement();
    if (!appGrid || !addApp) return;
    const folderEl = createFolderIconElement(folder);
    appGrid.insertBefore(folderEl, addApp);
    if (typeof window.applyGridPlacement === 'function') window.applyGridPlacement();
  }

  function updateFolderIconInGrid(folder) {
    const appGrid = getAppGrid();
    const addApp = getAddAppElement();
    if (!appGrid || !addApp) return;
    const existing = document.getElementById(folder.id);
    if (existing) {
      const newEl = createFolderIconElement(folder);
      appGrid.replaceChild(newEl, existing);
      if (typeof window.applyGridPlacement === 'function') window.applyGridPlacement();
    }
  }

  function promptCreateFolder() {
    const name = prompt(window.translate('createFolderPrompt', 'Enter folder name:'), window.translate('newFolder', 'New Folder'));
    if (!name || !name.trim()) return;

    const folder = window.AppGridState.createFolder(name.trim(), []);
    if (folder) {
      addFolderIconToGrid(folder);
    }
  }

  function removeAppIconFromGrid(appId) {
    const appEl = document.getElementById(appId);
    if (appEl && appEl.parentNode) {
      appEl.parentNode.removeChild(appEl);
    }
  }

  function promptDeleteFolder(folderId) {
    const folder = getFolder(folderId);
    if (!folder) return;

    const msg = window.translate('deleteFolderConfirm', 'Delete folder "' + folder.name + '"? Apps inside will be moved back to the grid.', { name: folder.name });
    if (confirm(msg)) {
      if (currentFolderId === folderId) closeFolderPopup();
      const releasedAppIds = Array.isArray(folder.apps) ? folder.apps.slice() : [];
      const deleted = window.AppGridState.deleteFolder(folderId);
      if (deleted && typeof window.removeAppIcon === 'function') {
        window.removeAppIcon(folderId);
        releasedAppIds.forEach(appId => window.addAppIcon(appId));
      }
    }
  }

  function showMoveToFolderSelector(appId) {
    const folders = getFolders();
    if (folders.length === 0) {
      const create = confirm(window.translate('noFoldersCreate', 'No folders yet. Create one now?'));
      if (create) {
        promptCreateFolder();
      }
      return;
    }

    moveToFolderAppId = appId;
    const selector = document.getElementById('move-to-folder-selector');
    const list = document.getElementById('move-to-folder-list');
    if (!selector || !list) return;

    list.innerHTML = '';
    folders.forEach(f => {
      const btn = document.createElement('button');
      btn.className = 'move-to-folder-option';
      btn.textContent = f.name;
      btn.addEventListener('click', function () {
        if (moveToFolderAppId) {
          const moved = window.AppGridState.moveAppToFolder(f.id, moveToFolderAppId);
          if (moved) {
            removeAppIconFromGrid(moveToFolderAppId);
            updateFolderIconInGrid(getFolder(f.id));
            // This path bypasses app-manager's removeAppIcon mutator, so
            // re-sync Alt+N badges whose slots shifted after the move.
            if (window.Shortcuts && typeof window.Shortcuts.refreshAppShortcutBadges === 'function') {
              window.Shortcuts.refreshAppShortcutBadges();
            }
          }
        }
        hideMoveToFolderSelector();
      });
      list.appendChild(btn);
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'move-to-folder-option cancel';
    cancelBtn.textContent = window.translate('cancel', 'Cancel');
    cancelBtn.addEventListener('click', hideMoveToFolderSelector);
    list.appendChild(cancelBtn);

    selector.style.display = 'flex';
  }

  function hideMoveToFolderSelector() {
    const selector = document.getElementById('move-to-folder-selector');
    if (selector) selector.style.display = 'none';
    moveToFolderAppId = null;
  }

  function refreshFolderUI(folderId) {
    const id = folderId || currentFolderId;
    const title = document.getElementById('folder-popup-title');
    if (title && id) {
      const folder = getFolder(id);
      if (folder) title.textContent = folder.name;
    }
    if (id) {
      const folder = getFolder(id);
      if (folder) updateFolderIconInGrid(folder);
    }
  }

  // Built-in internal tiles (AI/Weather/Games/Settings) launch through
  // click handlers bound to their grid ids; the popup's popup- prefixed
  // tiles never match those bindings, so route clicks through the shared
  // launcher instead of leaving a dead '#' link (issue #1010).
  function bindPopupTileClicks(popupApps) {
    popupApps.addEventListener('click', function (e) {
      const icon = e.target.closest('.app-icon');
      if (!icon || !icon.id.startsWith('popup-')) return;
      if (typeof window.openInternalApp !== 'function') return;
      if (window.openInternalApp(icon.id.slice('popup-'.length), e)) {
        closeFolderPopup();
      }
    });
  }

  function bindPopupDragReorder(popupApps) {
    let dragSrcId = null;
    let dragSrcElement = null;

    popupApps.addEventListener('dragstart', function (e) {
      const icon = e.target.closest('.app-icon');
      if (!icon) return;
      dragSrcId = icon.id.replace(/^popup-/, '');
      dragSrcElement = icon;
      icon.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragSrcId);
    });

    popupApps.addEventListener('dragover', function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const icon = e.target.closest('.app-icon');
      if (icon) {
        icon.classList.add('drag-over');
      }
    });

    popupApps.addEventListener('dragleave', function (e) {
      const icon = e.target.closest('.app-icon');
      if (icon) {
        icon.classList.remove('drag-over');
      }
    });

    popupApps.addEventListener('drop', function (e) {
      e.preventDefault();
      const targetIcon = e.target.closest('.app-icon');
      if (!targetIcon || !dragSrcId || !currentFolderId) return;

      const targetId = targetIcon.id.replace(/^popup-/, '');
      const folder = getFolder(currentFolderId);
      if (!folder) return;

      const toIdx = folder.apps.indexOf(targetId);
      if (toIdx === -1) return;

      window.AppGridState.reorderFolderApps(currentFolderId, dragSrcId, toIdx);
      renderFolderAppsInPopup();
    });

    popupApps.addEventListener('dragend', function () {
      if (dragSrcElement) {
        dragSrcElement.classList.remove('dragging');
      }
      popupApps.querySelectorAll('.app-icon').forEach(el => el.classList.remove('drag-over'));
      dragSrcId = null;
      dragSrcElement = null;
    });
  }

  function bindPopupDismissal() {
    const popup = document.getElementById('folder-popup');
    if (popup) {
      popup.addEventListener('click', function (e) {
        if (e.target === popup) closeFolderPopup();
      });
    }

    // Backdrop click on move-to-folder selector
    const selector = document.getElementById('move-to-folder-selector');
    if (selector) {
      selector.addEventListener('click', function (e) {
        if (e.target === selector && selector.style.display === 'flex') {
          hideMoveToFolderSelector();
        }
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        const selector = document.getElementById('move-to-folder-selector');
        if (selector && selector.style.display === 'flex') {
          hideMoveToFolderSelector();
          return;
        }
        const folderPopup = document.getElementById('folder-popup');
        if (folderPopup && folderPopup.style.display === 'flex') {
          closeFolderPopup();
        }
      }
    });
  }

  function setupFolderPopupListeners() {
    const closeBtn = document.getElementById('folder-popup-close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', closeFolderPopup);
    }

    const renameBtn = document.getElementById('folder-popup-rename-btn');
    if (renameBtn) {
      renameBtn.addEventListener('click', function () {
        if (currentFolderId) promptRenameFolder(currentFolderId);
      });
    }

    const popupApps = document.getElementById('folder-popup-apps');
    if (popupApps) {
      bindPopupTileClicks(popupApps);
      bindPopupDragReorder(popupApps);
    }

    bindPopupDismissal();
  }

  window.AppFolders = {
    createFolderIconElement,
    addFolderIconToGrid,
    openFolderPopup,
    closeFolderPopup,
    promptCreateFolder,
    promptRenameFolder,
    promptDeleteFolder,
    showMoveToFolderSelector,
    refreshFolderUI,
    renderFolderAppsInPopup,
    get currentFolderId() { return currentFolderId; },
    getFolders,
    getFolder,
    getFolderAppData,
    buildStackedPreviewHtml
  };

  function init() {
    setupFolderPopupListeners();
    document.dispatchEvent(new CustomEvent('appFoldersReady'));
    if (window.__appGridState.phase !== 'rendered' && typeof window.renderAllApps === 'function') {
      window.renderAllApps();
    }
  }

  window.onDomReady(init);

})();

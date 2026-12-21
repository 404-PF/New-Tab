// src/features/shortcuts.js - Keyboard shortcuts for common actions

(function () {
  'use strict';

  const STORAGE_KEY = 'customShortcuts';
  const APP_SHORTCUTS_KEY = 'appShortcutsEnabled';
  const APP_SHORTCUT_MAX_SLOT = 9;

  // Bounds for the fallback paint in scheduleSectionRenderFallback(): init
  // holds its first render until window.i18n exists, and a non-English locale
  // load that stalls would otherwise keep languageChanged from ever firing.
  const SECTION_RENDER_FALLBACK_DELAY_MS = 2000;
  const SECTION_RENDER_FALLBACK_MAX_WAITS = 8;

  const DEFAULT_SHORTCUTS = {
    focusSearch: '/',
    openSettings: 'Ctrl+,',
    toggleFocusMode: 'Ctrl+Shift+F',
    toggleSimpleMode: 'Ctrl+Shift+S',
    toggleTodo: 'Ctrl+Shift+T',
    toggleNotes: 'Ctrl+Shift+N',
    openAi: 'Ctrl+Shift+A',
    closeModal: 'Escape'
  };

  const ACTION_LABEL_KEYS = {
    focusSearch: 'shortcutFocusSearch',
    openSettings: 'shortcutOpenSettings',
    toggleFocusMode: 'shortcutToggleFocusMode',
    toggleSimpleMode: 'shortcutToggleSimpleMode',
    toggleTodo: 'shortcutToggleTodo',
    toggleNotes: 'shortcutToggleNotes',
    openAi: 'shortcutOpenAi',
    closeModal: 'shortcutCloseModal'
  };

  function t(key) {
    return window.i18n && typeof window.i18n.t === 'function' ? window.i18n.t(key) : key;
  }

  // closeHook(el) returns true when it handled the close; otherwise the
  // default class/display removal runs.
  const MODAL_SELECTORS = [
    // First so Escape always dismisses the topmost overlay before any modal
    // underneath it (e.g. Settings) that may also be open.
    {
      // The confirm dialog owns a pending Promise: only stripping the class
      // would strand it (and the node's 200ms removal), so route through
      // the close hook instead. Delegates to window.ModalHelper when
      // available so Escape uses the single close contract.
      selector: '#bg-confirm-dialog',
      cssClass: 'bg-confirm-open',
      closeHook() {
        if (window.ModalHelper && typeof window.ModalHelper.closeById === 'function') {
          return window.ModalHelper.closeById('bg-confirm-dialog');
        }
        const bg = window._customBackgrounds;
        if (bg && typeof bg.closeConfirmDialog === 'function') {
          bg.closeConfirmDialog();
          return true;
        }
        return false;
      }
    },
    {
      // Confirm dialogs route Escape through the same cancel path as buttons:
      // ModalHelper.closeById clicks .ai-confirm-cancel so listeners detach.
      selector: '#ai-confirm-dialog',
      cssClass: 'ai-confirm-open',
      closeHook(el) {
        if (window.ModalHelper && typeof window.ModalHelper.closeById === 'function') {
          return window.ModalHelper.closeById('ai-confirm-dialog');
        }
        const cancelBtn = el.querySelector('.ai-confirm-cancel');
        if (cancelBtn) {
          cancelBtn.click();
          return true;
        }
        return false;
      }
    },
    { selector: '#todo-edit-modal', cssClass: 'modal-open' },
    {
      selector: '#add-app-modal',
      cssClass: 'modal-open',
      // Escape must fully reset the Add App modal, not just hide it: the URL
      // input keeps focus, so a later Enter would still save against a stale
      // editingAppId. Blur it and route through the close hook that clears
      // that state and the pending preview.
      closeHook() {
        const urlInput = document.getElementById('add-app-url');
        if (urlInput) urlInput.blur();
        if (typeof window.closeAddAppModal === 'function') {
          window.closeAddAppModal();
          return true;
        }
        return false;
      }
    },
    { selector: '#rename-app-modal', cssClass: 'modal-open' },
    { selector: '#thumbnail-app-modal', cssClass: 'modal-open' },
    { selector: '#delete-app-modal', cssClass: 'modal-open' },
    {
      // Clear-completed listeners live in todo.js: route through its hide
      // hook so they are detached instead of only stripping the class.
      selector: '#clear-completed-dialog',
      cssClass: 'ai-confirm-open',
      closeHook() {
        if (typeof window.hideClearCompletedDialog === 'function') {
          window.hideClearCompletedDialog();
          return true;
        }
        return false;
      }
    },
    {
      // Import dialogs own their listeners in todo.js/data-manager.js: clicking
      // cancel runs hideDialog cleanup instead of only stripping the class.
      selector: '#import-todos-dialog',
      cssClass: 'ai-confirm-open',
      closeHook(el) {
        if (window.ModalHelper && typeof window.ModalHelper.closeById === 'function') {
          return window.ModalHelper.closeById('import-todos-dialog');
        }
        const cancelBtn = el.querySelector('.ai-confirm-cancel');
        if (cancelBtn) {
          cancelBtn.click();
          return true;
        }
        return false;
      }
    },
    {
      // Data-import cleanup lives in data-manager.js hideDialog: route through
      // cancel so listeners detach and no import is applied.
      selector: '#data-import-dialog',
      cssClass: 'ai-confirm-open',
      closeHook(el) {
        if (window.ModalHelper && typeof window.ModalHelper.closeById === 'function') {
          return window.ModalHelper.closeById('data-import-dialog');
        }
        const cancelBtn = el.querySelector('.ai-confirm-cancel');
        if (cancelBtn) {
          cancelBtn.click();
          return true;
        }
        return false;
      }
    },
    { selector: '#ai-chat-modal', cssClass: 'ai-modal-open' },
    { selector: '#settings-modal', cssClass: 'modal-open' },
    {
      selector: '#weather-app-modal',
      cssClass: 'modal-open',
      closeHook() {
        if (typeof window.WeatherApp === 'object' && typeof window.WeatherApp.close === 'function') {
          window.WeatherApp.close();
          return true;
        }
        return false;
      }
    },
    {
      // The relocated .todo-section lives inside this modal: only stripping
      // the class would strand the widget there, so route through
      // TodoApp.close() like the weather entry above.
      selector: '#todo-app-modal',
      cssClass: 'modal-open',
      closeHook() {
        if (typeof window.TodoApp === 'object' && typeof window.TodoApp.close === 'function') {
          window.TodoApp.close();
          return true;
        }
        return false;
      }
    },
    { selector: '#games-app-modal', cssClass: 'modal-open' },
    {
      selector: '#folder-popup',
      cssClass: 'folder-popup-open',
      bodyClass: true,
      closeHook() {
        if (typeof window.AppFolders === 'object' && window.AppFolders.closeFolderPopup) {
          window.AppFolders.closeFolderPopup();
          return true;
        }
        return false;
      }
    },
    { selector: '#move-to-folder-selector', useDisplay: true },
    {
      selector: '#app-context-menu',
      cssClass: 'context-menu-open',
      bodyClass: true,
      closeHook(el) {
        el.style.display = 'none';
        document.body.classList.remove('context-menu-open');
        window.dispatchEvent(new CustomEvent('contextMenuClose'));
        return true;
      }
    }
  ];

  let activeShortcuts = {};
  let rebindingAction = null;
  let rebindingKeyHandler = null;
  let initialized = false;

  function loadShortcuts() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const sanitized = {};
        for (const action in DEFAULT_SHORTCUTS) {
          if (
            Object.prototype.hasOwnProperty.call(parsed, action) &&
            typeof parsed[action] === 'string' &&
            parsed[action]
          ) {
            sanitized[action] = parsed[action];
          }
        }
        return Object.assign({}, DEFAULT_SHORTCUTS, sanitized);
      }
    } catch (e) {
      console.warn('Failed to load shortcuts:', STORAGE_KEY, e);
    }
    return Object.assign({}, DEFAULT_SHORTCUTS);
  }

  function saveShortcuts(shortcuts) {
    try {
      const result = localStorage.setItem(STORAGE_KEY, JSON.stringify(shortcuts));
      return result !== false; // NOSONAR - the storage bridge may return false while native Storage#setItem returns void.
    } catch (e) {
      console.warn('Failed to save shortcuts:', STORAGE_KEY, e);
      return false;
    }
  }

  // Pass a per-operation state object to show the toast at most once per operation.
  function showShortcutSaveError(state) {
    if (state) {
      if (state.toastShown) return;
      state.toastShown = true;
    }
    const message = t('shortcutSaveError');
    window.notifyToast(message, 'error', 'shortcuts');
  }

  // Resolves to whether the reset was persisted. The storage bridge's sync
  // removeItem() returns undefined and restores the value later if
  // chrome.storage fails, so prefer removeItemAsync() and check its result.
  function resetShortcuts() {
    if (rebindingAction) cancelRebinding();
    const toastState = { toastShown: false };

    const reportFailure = () => {
      try {
        showShortcutSaveError(toastState);
      } catch (e) {
        console.warn('Failed to show shortcut save error:', e);
      }
    };

    // A refresh/render error must not change the persistence outcome: when the
    // reset was saved it still resolves true without the "not saved" toast.
    const finish = (persisted) => {
      try {
        // On failure the bridge has already restored the stored value, so reloading rolls back.
        activeShortcuts = loadShortcuts();
        renderShortcutsSection();
      } catch (e) {
        console.warn('Failed to refresh shortcuts after reset:', STORAGE_KEY, e);
      }
      if (!persisted) {
        reportFailure();
      }
      return persisted;
    };

    const fail = (e) => {
      console.warn('Failed to reset shortcuts:', STORAGE_KEY, e);
      return finish(false);
    };

    const settle = (run) => {
      try {
        return run();
      } catch (e) {
        console.warn('Failed to reset shortcuts:', STORAGE_KEY, e);
        reportFailure();
        return false;
      }
    };

    if (typeof localStorage.removeItemAsync === 'function') {
      let pending;
      try {
        pending = localStorage.removeItemAsync(STORAGE_KEY);
      } catch (e) {
        return Promise.resolve(settle(() => fail(e)));
      }
      // finish() and fail() catch their own render/toast errors, so this chain
      // cannot reject and the click handler never sees an unhandled rejection.
      return Promise.resolve(pending).then((result) => finish(result === true), fail);
    }

    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      return Promise.resolve(settle(() => fail(e)));
    }
    // A later chrome.storage restore is handled by the storageBridgeWriteError listener.
    return Promise.resolve(settle(() => finish(localStorage.getItem(STORAGE_KEY) === null)));
  }

  function formatCombo(e) {
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.shiftKey) parts.push('Shift');
    if (e.altKey) parts.push('Alt');

    let key = e.key;
    if (key === ' ') key = 'Space';
    else if (key.length === 1) key = key.toUpperCase();

    const modifiers = ['Control', 'Shift', 'Alt', 'Meta'];
    if (!modifiers.includes(e.key)) {
      parts.push(key);
    }
    return parts.join('+');
  }

  function isTextInputFocused() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') return true;
    return false;
  }

  // --- Positional app launch shortcuts (Alt+1..9, issue #1061) ---

  function appLaunchEnabled() {
    try {
      return window.readDefaultOnFlag(APP_SHORTCUTS_KEY);
    } catch (e) {
      console.warn('Failed to read ' + APP_SHORTCUTS_KEY + ':', e);
      return true;
    }
  }

  function setAppLaunchEnabled(enabled) {
    try {
      return localStorage.setItem(APP_SHORTCUTS_KEY, enabled ? 'true' : 'false') !== false; // NOSONAR - the storage bridge may return false while native Storage#setItem returns void.
    } catch (e) {
      console.warn('Failed to save ' + APP_SHORTCUTS_KEY + ':', e);
      return false;
    }
  }

  // The Games feature toggle hides its tile with display:none without removing
  // it from appOrder, so the slot walk must skip it or every later visible tile
  // would get a shifted Alt+N key.
  function isGamesAppDisabled() {
    if (window.gamesHelpers && typeof window.gamesHelpers.isEnabled === 'function') {
      return !window.gamesHelpers.isEnabled();
    }
    try {
      return localStorage.getItem('games_enabled') === 'false';
    } catch (e) {
      console.warn('Failed to read games_enabled:', e);
      return false;
    }
  }

  // Maps grid slot ids to their Alt+N combo, walking appOrder. Folders occupy
  // a slot (their combo opens the popup); hidden default apps, apps inside
  // folders, and a Games tile disabled by the feature toggle are skipped and
  // do not consume a slot.
  function getAppShortcutMap() {
    const map = {};
    if (!appLaunchEnabled()) return map;
    const state = window.AppGridState;
    if (!state || typeof state.getOrder !== 'function') return map;
    const order = state.getOrder();
    if (!Array.isArray(order)) return map;

    const folderedIds = new Set();
    if (typeof state.getFolders === 'function') {
      (state.getFolders() || []).forEach((folder) => {
        (Array.isArray(folder.apps) ? folder.apps : []).forEach((appId) => folderedIds.add(appId));
      });
    }
    const hiddenIds = new Set(
      typeof state.getHiddenDefaultApps === 'function' ? state.getHiddenDefaultApps() : []
    );

    let slot = 1;
    for (const id of order) {
      if (slot > APP_SHORTCUT_MAX_SLOT) break;
      if (folderedIds.has(id) || hiddenIds.has(id)) continue;
      if (id === 'games-app' && isGamesAppDisabled()) continue;
      map[id] = 'Alt+' + slot;
      slot += 1;
    }
    return map;
  }

  function getAppShortcutForId(id) {
    return getAppShortcutMap()[id] || null;
  }

  // Resolves a positional slot to its grid id, or null when the slot is empty.
  function getAppShortcutSlotId(slot) {
    const combo = 'Alt+' + slot;
    const map = getAppShortcutMap();
    const ids = Object.keys(map);
    for (let i = 0; i < ids.length; i++) {
      if (map[ids[i]] === combo) return ids[i];
    }
    return null;
  }

  function launchAppFromShortcut(id, e) {
    const state = window.AppGridState;
    const folders = state && typeof state.getFolders === 'function' ? state.getFolders() || [] : [];
    const isFolder = folders.some((folder) => folder.id === id);
    if (isFolder) {
      if (window.AppFolders && typeof window.AppFolders.openFolderPopup === 'function') {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        window.AppFolders.openFolderPopup(id);
        return true;
      }
      return false;
    }

    if (typeof window.openInternalApp === 'function' && window.openInternalApp(id, e)) {
      return true;
    }

    const tile = document.getElementById(id);
    if (!tile || !tile.classList || !tile.classList.contains('app-icon')) return false;
    const href = tile.getAttribute('href');
    if (!href || href === '#') return false;
    if (e && typeof e.preventDefault === 'function') e.preventDefault();

    let openInNewTab = true;
    try {
      openInNewTab = window.readDefaultOnFlag('openAppsInNewTab');
    } catch (err) {
      console.warn('Failed to read openAppsInNewTab:', err);
    }
    if (openInNewTab) {
      window.open(href, '_blank', 'noopener,noreferrer');
    } else {
      window.location.href = href;
    }
    return true;
  }

  // After the global-action loop: Alt+1..9 launches the matching grid slot.
  // Global shortcuts always win, so a user-bound Alt+digit on a global action
  // can never be shadowed by the positional launcher. Match on e.code so the
  // physical digit row works on macOS, where Option+digit changes e.key, and
  // ignore auto-repeat so a held chord opens a single tab.
  function handleAppShortcutKeydown(e) {
    if (e.repeat || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
    const digit = /^Digit([1-9])$/.exec(e.code || '');
    if (!digit) return false;
    const id = getAppShortcutSlotId(Number.parseInt(digit[1], 10));
    if (!id) return false;
    return launchAppFromShortcut(id, e);
  }

  // Syncs on-tile key badges and titles with the current slot map. Full grid
  // renders bake badges in via createAppIconElement; this covers in-place
  // mutations (drag reorder, hide/show, toggle change).
  function refreshAppShortcutBadges() {
    const grid = document.getElementById('app-grid');
    if (!grid) return;
    const map = getAppShortcutMap();
    grid.querySelectorAll('.app-icon').forEach((tile) => {
      const combo = map[tile.id] || null;
      const nameEl = tile.querySelector('.app-name');
      let baseTitle = nameEl ? nameEl.textContent : '';
      if (!baseTitle) {
        baseTitle = tile.title ? tile.title.replace(/ \([^)]*\)$/, '') : '';
      }
      let badge = tile.querySelector('.app-shortcut-badge');
      if (!combo) {
        if (badge) badge.remove();
        tile.title = baseTitle;
        // The grid sets aria-label on every tile; restore the base title
        // instead of dropping the attribute.
        tile.setAttribute('aria-label', baseTitle);
        return;
      }
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'app-shortcut-badge';
        const iconWrap = tile.querySelector('.icon');
        if (iconWrap) iconWrap.appendChild(badge);
      }
      badge.textContent = combo;
      const labeled = baseTitle + ' (' + combo + ')';
      tile.title = labeled;
      tile.setAttribute('aria-label', labeled);
    });
  }

  // Reveals the Alt+N tile badges only while Alt is physically held.
  function syncAltHeldClass(e) {
    if (document.body) document.body.classList.toggle('alt-held', !!e.altKey);
  }

  function clearAltHeldClass() {
    if (document.body) document.body.classList.remove('alt-held');
  }

  function focusSearchBar() {
    if (localStorage.getItem('searchBoxEnabled') === 'false') return;
    const input = document.querySelector('.search-bar input');
    if (input) input.focus();
  }

  function openSettingsModal() {
    const modal = document.getElementById('settings-modal');
    if (modal) modal.classList.add('modal-open');
  }

  // Opens the AI assistant through the same handler as the ai-app grid tile
  // (issue #1185) and closes it when it is already open, matching the
  // Todo/Notes toggle behaviour. Both targets are resolved at keydown time:
  // bootstrap.js loads this module before app-manager.js and ai-service.js.
  function openAiAssistant(event) {
    const modal = document.getElementById('ai-chat-modal');
    const isOpen = !!modal && modal.classList.contains('ai-modal-open');

    if (isOpen) {
      if (window.AIService && typeof window.AIService.close === 'function') {
        window.AIService.close();
      } else if (modal) {
        modal.classList.remove('ai-modal-open');
      }
      return;
    }

    if (typeof window.openInternalApp === 'function' && window.openInternalApp('ai-app', event)) {
      return;
    }
    if (window.AIService && typeof window.AIService.open === 'function') {
      window.AIService.open();
    }
  }

  function persistToggleOrFallback(key, value) {
    if (typeof window.persistSetting === 'function') {
      return window.persistSetting(key, value);
    }
    try {
      return typeof window.persistFeatureToggle === 'function'
        ? window.persistFeatureToggle(key, value)
        : localStorage.setItem(key, value) !== false; // NOSONAR - the storage bridge may return false while native Storage#setItem returns void.
    } catch (e) {
      console.warn('Failed to save ' + key + ':', e);
      return false;
    }
  }

  function reportToggleSaveError() {
    if (!window.reportFeatureToggleSaveError()) {
      console.warn('Failed to save a feature setting. Your last action was not saved.');
    }
  }

  function toggleSimpleMode() {
    const checkbox = document.getElementById('simple-mode-checkbox');
    if (checkbox) {
      if (typeof window.setSimpleMode === 'function' && typeof window.persistSetting === 'function') {
        window.setSimpleMode(!checkbox.checked);
        return;
      }
      checkbox.checked = !checkbox.checked;
      const persisted = persistToggleOrFallback('simpleMode', checkbox.checked);
      if (typeof window.applySimpleMode === 'function') {
        window.applySimpleMode();
      }
      if (!persisted) {
        reportToggleSaveError();
      }
    }
  }

  function toggleFocusMode() {
    if (typeof window.toggleFocusMode === 'function') {
      window.toggleFocusMode();
      return;
    }

    let current = false;
    try {
      current = localStorage.getItem('focusMode') === 'true';
    } catch (e) {
      console.warn('Failed to read focusMode:', e);
    }
    const persisted = persistToggleOrFallback('focusMode', current ? 'false' : 'true');

    if (typeof window.applyFocusMode === 'function') {
      window.applyFocusMode();
    }
    if (!persisted) {
      reportToggleSaveError();
    }
  }

  function toggleDefaultOnFeature({ key, applyFnName }) {
    let current = true;
    try {
      current = window.readDefaultOnFlag(key);
    } catch (e) {
      console.warn(`Failed to read ${key}:`, e);
    }
    const persisted = persistToggleOrFallback(key, current ? 'false' : 'true');
    if (typeof window[applyFnName] === 'function') {
      window[applyFnName]();
    }
    if (!persisted) {
      reportToggleSaveError();
    }
  }

  function toggleTodo() {
    toggleDefaultOnFeature({ key: 'todoEnabled', applyFnName: 'applyTodoEnabled' });
  }

  function toggleNotes() {
    toggleDefaultOnFeature({ key: 'notesEnabled', applyFnName: 'applyNotesEnabled' });
  }

  function closeModal() {
    for (let i = 0; i < MODAL_SELECTORS.length; i++) {
      const def = MODAL_SELECTORS[i];
      const el = document.querySelector(def.selector);
      if (!el) continue;

      if (def.selector === '#games-app-modal') {
        if (el.open === true || el.classList.contains(def.cssClass)) {
          if (typeof window.GamesApp === 'object' && typeof window.GamesApp.close === 'function') {
            window.GamesApp.close();
          } else if (typeof el.close === 'function') {
            el.close();
          }
          return true;
        }
      }

      if (def.bodyClass) {
        if (def.cssClass && document.body.classList.contains(def.cssClass)) {
          if (!(def.closeHook && def.closeHook(el))) {
            el.style.display = 'none';
            document.body.classList.remove(def.cssClass);
          }
          return true;
        }
      } else if (def.useDisplay) {
        if (el.style.display === 'flex' || el.style.display === 'block') {
          el.style.display = 'none';
          return true;
        }
      } else if (def.cssClass && el.classList.contains(def.cssClass)) {
        if (def.closeHook && def.closeHook(el)) return true;
        el.classList.remove(def.cssClass);
        return true;
      }
    }
    return false;
  }

  function executeAction(action, event) {
    switch (action) {
      case 'focusSearch':
        focusSearchBar();
        break;
      case 'openSettings':
        openSettingsModal();
        break;
      case 'toggleSimpleMode':
        toggleSimpleMode();
        break;
      case 'toggleFocusMode':
        toggleFocusMode();
        break;
      case 'toggleTodo':
        toggleTodo();
        break;
      case 'toggleNotes':
        toggleNotes();
        break;
      case 'openAi':
        openAiAssistant(event);
        break;
      case 'closeModal':
        closeModal();
        break;
    }
  }

  function handleKeydown(e) {
    if (rebindingAction) return;

    if (e.key === 'Escape') {
      if (closeModal()) {
        e.preventDefault();
      }
      return;
    }

    // Ctrl+K / Cmd+K always focuses search, even inside text inputs
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      focusSearchBar();
      return;
    }

    const combo = formatCombo(e);

    // Modifier combos cannot be typed into a field, so the AI and Focus Mode
    // shortcuts stay live inside text inputs. Plain-key rebinds remain guarded
    // so the bound character can still be typed.
    const isModifiedAiCombo = combo === activeShortcuts.openAi && (e.ctrlKey || e.metaKey || e.altKey);
    const isModifiedFocusCombo = combo === activeShortcuts.toggleFocusMode &&
      (e.ctrlKey || e.metaKey || e.altKey);
    if (isTextInputFocused() && !isModifiedFocusCombo && !isModifiedAiCombo) return;

    for (const action in activeShortcuts) {
      if (activeShortcuts[action] === combo) {
        e.preventDefault();
        executeAction(action, e);
        return;
      }
    }

    // Positional app launch (Alt+1..9). Reached only when no global action
    // matched, and the text-input guard above already blocked typing contexts.
    handleAppShortcutKeydown(e);
  }

  function createSettingIcon(innerMarkup) {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'setting-icon');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2');
    icon.innerHTML = innerMarkup;
    return icon;
  }

  function createSettingOption(iconEl, contentEl) {
    const option = document.createElement('div');
    option.className = 'general-option';

    const card = document.createElement('div');
    card.className = 'setting-card';

    card.appendChild(iconEl);
    card.appendChild(contentEl);
    option.appendChild(card);
    return option;
  }

  function renderShortcutsSection() {
    const container = document.getElementById('shortcuts-options');
    if (!container) return;

    container.innerHTML = '';

    for (const action in DEFAULT_SHORTCUTS) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_SHORTCUTS, action)) continue;

      const combo = activeShortcuts[action] || DEFAULT_SHORTCUTS[action];
      const label = t(ACTION_LABEL_KEYS[action] || action);

      const icon = createSettingIcon('<rect x="2" y="4" width="20" height="16" rx="2"></rect>' +
        '<path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"></path>');

      const content = document.createElement('div');
      content.className = 'setting-content';

      const labelEl = document.createElement('label');
      labelEl.textContent = label;

      const comboBtn = document.createElement('button');
      comboBtn.className = 'shortcut-combo-btn';
      comboBtn.textContent = combo;
      comboBtn.dataset.action = action;
      comboBtn.addEventListener('click', function () {
        startRebinding(action, this);
      });

      content.appendChild(labelEl);
      content.appendChild(comboBtn);
      container.appendChild(createSettingOption(icon, content));
    }

    // Positional app-launch toggle: Alt+1..9 over the grid (issue #1061).
    const toggleIcon = createSettingIcon('<rect x="2" y="4" width="20" height="16" rx="2"></rect>' +
      '<path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 15h8"></path>');

    const toggleContent = document.createElement('div');
    toggleContent.className = 'setting-content';

    const toggleLabel = document.createElement('label');
    toggleLabel.textContent = t('shortcutAppLaunch');
    toggleLabel.htmlFor = 'app-shortcuts-enabled-setting';

    const toggleCheckbox = document.createElement('input');
    toggleCheckbox.id = 'app-shortcuts-enabled-setting';
    toggleCheckbox.type = 'checkbox';
    toggleCheckbox.checked = appLaunchEnabled();
    toggleCheckbox.addEventListener('change', function () {
      const persisted = setAppLaunchEnabled(this.checked);
      if (!persisted) {
        this.checked = appLaunchEnabled();
        showShortcutSaveError();
        return;
      }
      refreshAppShortcutBadges();
    });

    toggleContent.appendChild(toggleLabel);
    toggleContent.appendChild(toggleCheckbox);
    container.appendChild(createSettingOption(toggleIcon, toggleContent));
  }

  function startRebinding(action, btn) {
    if (rebindingAction) {
      cancelRebinding();
      const container = document.getElementById('shortcuts-options');
      const liveBtn = container && container.querySelector('.shortcut-combo-btn[data-action="' + action + '"]');
      if (liveBtn) {
        btn = liveBtn;
      }
    }

    rebindingAction = action;
    btn.textContent = t('shortcutPressAKey');
    btn.classList.add('rebinding');

    rebindingKeyHandler = function (e) {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        cancelRebinding();
        return;
      }

      const combo = formatCombo(e);
      const modifiers = ['Control', 'Shift', 'Alt', 'Meta'];
      if (modifiers.includes(e.key)) return;

      const previousShortcuts = { ...activeShortcuts };

      // If another action already uses this combo, swap bindings
      for (const otherAction in activeShortcuts) {
        if (otherAction !== action && activeShortcuts[otherAction] === combo) {
          activeShortcuts[otherAction] = activeShortcuts[action];
          break;
        }
      }

      activeShortcuts[action] = combo;
      const persisted = saveShortcuts(activeShortcuts);
      if (!persisted) {
        activeShortcuts = previousShortcuts;
      }
      renderShortcutsSection();
      if (!persisted) {
        showShortcutSaveError();
      }

      rebindingAction = null;
      document.removeEventListener('keydown', rebindingKeyHandler, true);
      rebindingKeyHandler = null;
    };

    document.addEventListener('keydown', rebindingKeyHandler, true);
  }

  function cancelRebinding() {
    if (!rebindingAction) return;
    rebindingAction = null;
    if (rebindingKeyHandler) {
      document.removeEventListener('keydown', rebindingKeyHandler, true);
      rebindingKeyHandler = null;
    }
    renderShortcutsSection();
  }

  window.addEventListener('storageBridgeWriteError', function (event) {
    const key = event?.detail?.key;

    // Async half of the app-launch toggle: chrome.storage can reject after
    // setItem already returned true. Wait a macrotask for the bridge rollback,
    // then resync the checkbox and badges and surface the failure once. The
    // synchronous-failure path already reverted the checkbox, so the desync
    // check keeps that path from reporting twice.
    if (key === APP_SHORTCUTS_KEY) {
      setTimeout(function () {
        const desired = appLaunchEnabled();
        const checkbox = document.getElementById('app-shortcuts-enabled-setting');
        if (!checkbox || checkbox.checked === desired) return;
        checkbox.checked = desired;
        refreshAppShortcutBadges();
        showShortcutSaveError();
      });
      return;
    }

    if (key !== STORAGE_KEY) return;

    setTimeout(function () {
      const persisted = loadShortcuts();
      if (JSON.stringify(persisted) === JSON.stringify(activeShortcuts)) return;
      activeShortcuts = persisted;
      renderShortcutsSection();
      showShortcutSaveError();
    });
  });

  // Fallback for the held first paint in initShortcuts(): a healthy boot
  // renders through the languageChanged event the startup applyLanguage()
  // sweep in settings.js dispatches, but a non-English locale load that stalls
  // keeps that sweep from ever settling and would leave the section empty
  // forever. Check on a bounded delay instead of waiting indefinitely: paint
  // once only when the section is still empty and window.i18n has been
  // installed for a full delay, so the startup sweep always wins the race and
  // the fallback never double-renders behind a languageChanged paint. When the
  // translations do arrive later, languageChanged owns that repaint as usual.
  function scheduleSectionRenderFallback() {
    let waits = 0;
    let i18nSeen = false;
    const check = function () {
      const container = document.getElementById('shortcuts-options');
      if (container && container.children.length > 0) return;
      const hasI18n = window.i18n && typeof window.i18n.t === 'function';
      if (!hasI18n) {
        // languages.js has not landed yet; its startup sweep will fire
        // languageChanged once it does, so only keep polling for a bounded
        // time in case that script sequence never completes.
        waits += 1;
        if (waits < SECTION_RENDER_FALLBACK_MAX_WAITS) {
          setTimeout(check, SECTION_RENDER_FALLBACK_DELAY_MS);
        }
        return;
      }
      if (i18nSeen) {
        if (container) renderShortcutsSection();
        return;
      }
      // First sighting: grant the startup applyLanguage() sweep one more
      // delay to paint through languageChanged before this fallback renders.
      i18nSeen = true;
      setTimeout(check, SECTION_RENDER_FALLBACK_DELAY_MS);
    };
    setTimeout(check, SECTION_RENDER_FALLBACK_DELAY_MS);
  }

  /** Wires shortcut storage, rendering, and app-badge refresh once per page load. */
  function initShortcuts() {
    if (initialized) return;
    initialized = true;
    activeShortcuts = loadShortcuts();
    document.addEventListener('keydown', handleKeydown);
    // Capture phase: the rebind handler stops propagation of every keydown.
    document.addEventListener('keydown', syncAltHeldClass, true);
    document.addEventListener('keyup', syncAltHeldClass, true);
    // keyup never arrives when focus leaves the page while Alt is down.
    window.addEventListener('blur', clearAltHeldClass);
    document.addEventListener('visibilitychange', clearAltHeldClass);

    // Generated row labels use plain textContent (no data-i18n), so re-render
    // on language change. Cancel any in-progress rebind first so its key
    // handler is removed and the prompt is not left dangling in the old language.
    window.addEventListener('languageChanged', function () {
      if (rebindingAction) {
        cancelRebinding();
      } else {
        renderShortcutsSection();
      }
    });

    const resetBtn = document.getElementById('shortcuts-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', resetShortcuts);
    }

    // bootstrap.js loads this module ahead of languages.js so the badges can
    // be baked into the first paint (issue #1144), so when the script
    // sequence runs after DOMContentLoaded (storage-bridge timeout) this init
    // sees no window.i18n yet. Skip the first paint in that case: the
    // languageChanged listener registered above renders the section as soon
    // as settings.js' startup applyLanguage() sweep runs, instead of writing
    // raw i18n keys into the settings panel first. If that sweep never settles
    // (a non-English locale load that stalls), scheduleSectionRenderFallback()
    // paints the section on a bounded delay rather than leaving it empty.
    if (window.i18n && typeof window.i18n.t === 'function') {
      renderShortcutsSection();
    } else {
      scheduleSectionRenderFallback();
    }

    // Issue #1144: the grid can be painted by app-manager.js before this
    // module executes, so the Alt+1..9 badges were never baked in and only
    // the first in-place mutation (a drag drop) painted them. Sync now when
    // the grid is already up; cover the opposite ordering through the
    // appGridReady event that app-grid-state.js dispatches on first render.
    if (window.__appGridState && window.__appGridState.phase === 'rendered') {
      refreshAppShortcutBadges();
    }
    window.addEventListener('appGridReady', refreshAppShortcutBadges);
  }

  window.onDomReady(initShortcuts);

  window.Shortcuts = {
    init: initShortcuts,
    load: loadShortcuts,
    save: saveShortcuts,
    reset: resetShortcuts,
    cancel: cancelRebinding,
    formatCombo: formatCombo,
    isTextInputFocused: isTextInputFocused,
    executeAction: executeAction,
    handleKeydown: handleKeydown,
    renderShortcutsSection: renderShortcutsSection,
    appLaunchEnabled: appLaunchEnabled,
    setAppLaunchEnabled: setAppLaunchEnabled,
    getAppShortcutMap: getAppShortcutMap,
    getAppShortcutForId: getAppShortcutForId,
    launchAppFromShortcut: launchAppFromShortcut,
    refreshAppShortcutBadges: refreshAppShortcutBadges,
    selectors: MODAL_SELECTORS,
    closeModal: closeModal
  };
})();

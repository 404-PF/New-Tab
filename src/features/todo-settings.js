// src/features/todo-settings.js - Todo feature settings (issue #1856)
// The todo list is a grid tile: app-manager.js mounts .todo-section into
// #app-grid while todoEnabled is not "false". This file owns the todo settings
// that live in the Settings dialog and keeps them in step with storage.

(function () {
  'use strict';

  // ===================== Storage helpers =====================

  function loadTodoEnabled() {
    return window.readDefaultOnFlag('todoEnabled');
  }

  function loadTodoReminderEnabled() {
    return localStorage.getItem('todoReminderEnabled') === 'true';
  }

  function loadTodoReminderLeadTime() {
    const val = localStorage.getItem('todoReminderLeadTime');
    if (val === null) return 30;
    const num = Number.parseInt(val, 10);
    return Number.isNaN(num) ? 30 : num;
  }

  function loadTodoStatsEnabled() {
    return localStorage.getItem('todoStatsEnabled') === 'true';
  }

  // ===================== Apply helpers =====================

  function applyTodoEnabled() {
    const enabled = loadTodoEnabled();
    // Hide the tile even while it is still outside the grid (first paint).
    const todoSection = document.getElementById('todo-widget');
    if (todoSection) todoSection.style.display = enabled ? '' : 'none';
    if (window.applyGridPlacement) window.applyGridPlacement();
    const checkbox = document.getElementById('todo-enabled-setting');
    if (checkbox) checkbox.checked = enabled;
  }

  function applyTodoReminderEnabled() {
    const enabled = loadTodoReminderEnabled();
    const setting = document.getElementById('todo-reminder-enabled-setting');
    if (setting) setting.checked = enabled;
    const leadTimeOption = document.getElementById('todo-reminder-lead-time-option');
    if (leadTimeOption) {
      leadTimeOption.style.display = enabled ? '' : 'none';
    }
  }

  function applyTodoReminderLeadTime() {
    const leadTime = loadTodoReminderLeadTime();
    const select = document.getElementById('todo-reminder-lead-time');
    if (select) select.value = String(leadTime);
  }

  function applyTodoStatsEnabled() {
    const enabled = loadTodoStatsEnabled();
    const setting = document.getElementById('todo-stats-enabled-setting');
    if (setting) setting.checked = enabled;
    if (window.applyTodoStatsVisibility) window.applyTodoStatsVisibility();
  }

  // Re-applies every todo setting; used at init and after a settings import so
  // the Settings controls and the todo tile react without reload.
  function applyTodoAppSettings() {
    applyTodoEnabled();
    applyTodoReminderEnabled();
    applyTodoReminderLeadTime();
    applyTodoStatsEnabled();
  }

  // ===================== Settings persistence =====================

  function reportToggleSaveError() {
    window.reportFeatureToggleSaveError();
  }

  // ===================== Event listeners =====================

  function setupSettingsListeners() {
    const todoEnabledSetting = document.getElementById('todo-enabled-setting');
    if (todoEnabledSetting) {
      todoEnabledSetting.addEventListener('change', function () {
        const persisted = window.persistSetting('todoEnabled', this.checked);
        applyTodoEnabled();
        if (!persisted) reportToggleSaveError();
      });
    }

    const todoStatsEnabledSetting = document.getElementById('todo-stats-enabled-setting');
    if (todoStatsEnabledSetting) {
      todoStatsEnabledSetting.addEventListener('change', function () {
        const persisted = window.persistSetting('todoStatsEnabled', this.checked);
        applyTodoStatsEnabled();
        if (!persisted) reportToggleSaveError();
      });
    }

    const todoReminderEnabledSetting = document.getElementById('todo-reminder-enabled-setting');
    if (todoReminderEnabledSetting) {
      todoReminderEnabledSetting.addEventListener('change', function () {
        const wasEnabled = loadTodoReminderEnabled();
        const persisted = window.persistSetting('todoReminderEnabled', this.checked);
        // Reapply from storage so a rejected write snaps the control back
        // instead of leaving the unsaved value on screen.
        applyTodoReminderEnabled();
        if (!persisted) {
          reportToggleSaveError();
          return;
        }
        if (typeof window.scheduleTodoReminderCheck === 'function') {
          const reEnabled = loadTodoReminderEnabled() && !wasEnabled;
          window.scheduleTodoReminderCheck(null, reEnabled);
        }
      });
    }

    const todoReminderLeadTime = document.getElementById('todo-reminder-lead-time');
    if (todoReminderLeadTime) {
      todoReminderLeadTime.addEventListener('change', function () {
        const persisted = window.persistSetting('todoReminderLeadTime', this.value);
        applyTodoReminderLeadTime();
        if (!persisted) {
          reportToggleSaveError();
          return;
        }
        if (typeof window.scheduleTodoReminderCheck === 'function') {
          window.scheduleTodoReminderCheck();
        }
      });
    }
  }

  // ===================== Async rollback resync =====================

  // chrome.storage reports a failed write asynchronously (runtime.lastError in
  // the set callback, after setItem already returned true). The bridge rolls
  // its cache back and fires storageBridgeWriteError, so these controls must be
  // reapplied from storage then, or they keep the rejected value (and the
  // reminder scheduler keeps the rejected schedule) until reload. Same #969
  // pattern as toast.js's FEATURE_TOGGLE_RESYNC.
  const ASYNC_ROLLED_BACK_KEYS = ['todoReminderEnabled', 'todoReminderLeadTime', 'todoStatsEnabled'];

  function migratedControlDesynced(key) {
    if (key === 'todoReminderEnabled') {
      const checkbox = document.getElementById('todo-reminder-enabled-setting');
      return Boolean(checkbox) && checkbox.checked !== loadTodoReminderEnabled();
    }
    if (key === 'todoReminderLeadTime') {
      const select = document.getElementById('todo-reminder-lead-time');
      return Boolean(select) && select.value !== String(loadTodoReminderLeadTime());
    }
    if (key === 'todoStatsEnabled') {
      const checkbox = document.getElementById('todo-stats-enabled-setting');
      return Boolean(checkbox) && checkbox.checked !== loadTodoStatsEnabled();
    }
    return false;
  }

  function setupStorageRollbackResync() {
    window.observeToggleResync({
      keys: ASYNC_ROLLED_BACK_KEYS,
      isDesynced: migratedControlDesynced,
      repair: function (key) {
        applyTodoAppSettings();
        if (key !== 'todoStatsEnabled' && typeof window.scheduleTodoReminderCheck === 'function') {
          window.scheduleTodoReminderCheck();
        }
      },
      report: reportToggleSaveError
    });
  }

  // ===================== Initialization =====================

  let initialized = false;
  function init() {
    if (initialized) return;
    initialized = true;
    applyTodoAppSettings();
    setupSettingsListeners();
    setupStorageRollbackResync();
  }

  window.onDomReady(init);

  window.loadTodoEnabled = loadTodoEnabled;
  window.applyTodoEnabled = applyTodoEnabled;
  window.applyTodoAppSettings = applyTodoAppSettings;

})();

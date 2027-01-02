import { beforeAll, beforeEach } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

// ------------------------------------------------------------------
// requestAnimationFrame / cancelAnimationFrame polyfills for jsdom
// ------------------------------------------------------------------
if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb) => {
    return setTimeout(cb, 0);
  };
}
if (typeof globalThis.cancelAnimationFrame === 'undefined') {
  globalThis.cancelAnimationFrame = (id) => {
    clearTimeout(id);
  };
}

// ------------------------------------------------------------------
// Native localStorage stand-in
// Node 22+ defines a built-in globalThis.localStorage getter that returns
// undefined without --localstorage-file. storage.js captures the native store
// when it loads, so without this its mirror writes fail and clear() silently
// restores old data between tests.
// ------------------------------------------------------------------
if (globalThis.localStorage === undefined && globalThis.jsdom?.window?.localStorage) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: globalThis.jsdom.window.localStorage
  });
}

// ------------------------------------------------------------------
// chrome API mock
// ------------------------------------------------------------------
const createEvent = () => {
  const listeners = new Set();

  return {
    addListener(listener) {
      listeners.add(listener);
    },

    removeListener(listener) {
      listeners.delete(listener);
    },

    hasListener(listener) {
      return listeners.has(listener);
    },

    // Test helper: drop all registered listeners so a re-injected module
    // doesn't leave duplicate handlers on the shared mock.
    _clearListeners() {
      listeners.clear();
    },

    _emit(...args) {
      listeners.forEach((listener) => {
        listener(...args);
      });
    }
  };
};

const createStorageArea = () => {
  let store = {};

  return {
    get(keys, callback) {
      let result = {};

      if (keys === null) {
        result = { ...store };
      } else if (typeof keys === 'string') {
        result[keys] = store[keys];
      } else if (Array.isArray(keys)) {
        keys.forEach((key) => {
          result[key] = store[key];
        });
      } else if (typeof keys === 'object') {
        result = { ...keys };
        Object.keys(keys).forEach((key) => {
          if (Object.prototype.hasOwnProperty.call(store, key)) {
            result[key] = store[key];
          }
        });
      }

      if (callback) {
        callback(result);
      }

      return Promise.resolve(result);
    },

    set(items, callback) {
      const changes = {};
      Object.keys(items).forEach((key) => {
        changes[key] = {
          oldValue: Object.prototype.hasOwnProperty.call(store, key) ? store[key] : undefined,
          newValue: items[key]
        };
      });

      store = { ...store, ...items };

      if (globalThis.chrome && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged._emit(changes, 'local');
      }

      if (callback) {
        callback();
      }

      return Promise.resolve();
    },

    remove(keys, callback) {
      const list = Array.isArray(keys) ? keys : [keys];
      const changes = {};

      list.forEach((key) => {
        changes[key] = {
          oldValue: Object.prototype.hasOwnProperty.call(store, key) ? store[key] : undefined,
          newValue: undefined
        };
        delete store[key];
      });

      if (globalThis.chrome && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged._emit(changes, 'local');
      }

      if (callback) {
        callback();
      }

      return Promise.resolve();
    },

    clear(callback) {
      const changes = {};
      Object.keys(store).forEach((key) => {
        changes[key] = {
          oldValue: store[key],
          newValue: undefined
        };
      });

      store = {};

      if (globalThis.chrome && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged._emit(changes, 'local');
      }

      if (callback) {
        callback();
      }

      return Promise.resolve();
    }
  };
};

globalThis.chrome = {
  action: {
    onClicked: {
      _listeners: [],
      addListener(fn) { chrome.action.onClicked._listeners.push(fn); },
      removeListener(fn) {
        chrome.action.onClicked._listeners = chrome.action.onClicked._listeners.filter(l => l !== fn);
      },
      _clearListeners() {
        chrome.action.onClicked._listeners = [];
      }
    }
  },
  i18n: {
    getMessage(messageName, substitutions) {
      const messages = {
        todoReminderTitle: 'Todo Reminder',
        todoReminderMessage: '$1$ \u2014 due $2$',
        todoReminderMarkDone: 'Mark done',
        todoReminderSnooze: 'Snooze'
      };
      let msg = messages[messageName] || messageName;
      if (substitutions && Array.isArray(substitutions)) {
        substitutions.forEach((sub, i) => {
          msg = msg.replace(new RegExp('\\$' + (i + 1) + '\\$', 'g'), sub);
        });
      }
      return msg;
    }
  },
  storage: {
    onChanged: createEvent(),
    local: createStorageArea(),
    sync: createStorageArea()
  },
  search: {
    query: async () => ({}) // no-op
  },
  permissions: {
    _granted: {},
    contains(permissions) {
      const origins = permissions && Array.isArray(permissions.origins) ? permissions.origins : [];
      return Promise.resolve(origins.every((origin) => chrome.permissions._granted[origin]));
    },
    request(permissions) {
      const origins = permissions && Array.isArray(permissions.origins) ? permissions.origins : [];
      origins.forEach((origin) => { chrome.permissions._granted[origin] = true; });
      return Promise.resolve(true);
    }
  },
  alarms: {
    _alarms: {},
    create(name, opts) {
      chrome.alarms._alarms[name] = opts;
    },
    get(name, callback) {
      callback(chrome.alarms._alarms[name] || null);
    },
    clear(name, callback) {
      delete chrome.alarms._alarms[name];
      if (callback) callback(true);
    },
    clearAll(callback) {
      chrome.alarms._alarms = {};
      if (callback) callback(true);
    }
  },
  notifications: {
    _notifications: {},
    create(id, opts, callback) {
      chrome.notifications._notifications[id] = opts;
      if (callback) callback(id);
    },
    clear(id, callback) {
      delete chrome.notifications._notifications[id];
      if (callback) callback(true);
    },
    onClicked: {
      _listeners: [],
      addListener(fn) { chrome.notifications.onClicked._listeners.push(fn); },
      removeListener(fn) {
        chrome.notifications.onClicked._listeners = chrome.notifications.onClicked._listeners.filter(l => l !== fn);
      },
      _clearListeners() {
        chrome.notifications.onClicked._listeners = [];
      }
    },
    onButtonClicked: {
      _listeners: [],
      addListener(fn) { chrome.notifications.onButtonClicked._listeners.push(fn); },
      removeListener(fn) {
        chrome.notifications.onButtonClicked._listeners = chrome.notifications.onButtonClicked._listeners.filter(l => l !== fn);
      },
      _clearListeners() {
        chrome.notifications.onButtonClicked._listeners = [];
      }
    }
  },
  runtime: {
    id: 'test-extension-id',
    _listeners: {},
    onInstalled: {
      addListener() {},
      removeListener() {}
    },
    onStartup: {
      addListener() {},
      removeListener() {}
    },
    onMessage: {
      _listeners: [],
      addListener(fn) { chrome.runtime.onMessage._listeners.push(fn); },
      removeListener(fn) {
        chrome.runtime.onMessage._listeners = chrome.runtime.onMessage._listeners.filter(l => l !== fn);
      },
      _clearListeners() {
        chrome.runtime.onMessage._listeners = [];
      }
    },
    sendMessage(msg, callback) {
      const listeners = chrome.runtime.onMessage._listeners;
      let handled = false;
      for (const fn of listeners) {
        const result = fn(msg, { tab: { id: 1 } }, () => {});
        if (result instanceof Promise) {
          result.catch(() => {});
        }
        handled = true;
      }
      if (callback) callback(handled ? { ok: true } : undefined);
      return Promise.resolve(handled ? { ok: true } : undefined);
    }
  },
  tabs: {
    create(opts) {}
  }
};

injectScript('src/core/storage.js');
injectScript('src/core/recurrence.js');
injectScript('src/core/todo-stats-core.js');
injectScript('src/core/dom-ready.js');
injectScript('src/core/indexeddb-connection.js');
// The #1081 fallback spec must run with toast.js entirely absent (its
// storageBridgeWriteError listener would otherwise intercept the rollback).
const TOAST_FREE_TEST_FILES = ['auto-theme-fallback-async-rollback.test.js'];
const currentTestFile = expect.getState().testPath ?? '';
if (!TOAST_FREE_TEST_FILES.some((name) => currentTestFile.endsWith(name))) {
  injectScript('src/core/toast.js');
}

// ------------------------------------------------------------------
// window.i18n mock
// ------------------------------------------------------------------
if (!globalThis.window) {
  Object.defineProperty(globalThis, 'window', {
    value: globalThis,
    writable: true,
    configurable: true
  });
}

// Same contract as getCustomBackgroundsApi() in src/data/custom-backgrounds.js, for specs that stub window._customBackgrounds directly.
if (!globalThis.window.getCustomBackgroundsApi) {
  globalThis.window.getCustomBackgroundsApi = () => globalThis.window._customBackgrounds || null;
}

// Same contract as translate() and translateOrFallback() in src/core/utils.js, for specs that load feature scripts alone.
if (!globalThis.window.translate) {
  globalThis.window.translate = (key, fallback, args) => (globalThis.window.i18n ? globalThis.window.i18n.t(key, args) : fallback);
}
if (!globalThis.window.translateOrFallback) {
  globalThis.window.translateOrFallback = (key, fallback, replacements) => {
    if (globalThis.window.i18n && typeof globalThis.window.i18n.t === 'function') {
      const translated = globalThis.window.i18n.t(key, replacements);
      if (translated && translated !== key) return translated;
    }
    return fallback || key;
  };
}
if (!globalThis.window.fillPlaceholders) {
  globalThis.window.fillPlaceholders = (text, replacements) => {
    let message = text;
    if (replacements && typeof replacements === 'object') {
      Object.entries(replacements).forEach(([placeholder, value]) => {
        message = message.replaceAll('{' + placeholder + '}', () => value);
      });
    }
    return message;
  };
}

const mockLanguages = [
  { code: 'en', flag: '\uD83C\uDDFA\uD83C\uDDF8', nativeName: 'English', nameKey: 'english' },
  { code: 'zh', flag: '\uD83C\uDDE8\uD83C\uDDF3', nativeName: '中文', nameKey: 'chinese' },
  { code: 'ja', flag: '\uD83C\uDDEF\uD83C\uDDF5', nativeName: '日本語', nameKey: 'japanese' },
  { code: 'ko', flag: '\uD83C\uDDF0\uD83C\uDDF7', nativeName: '한국어', nameKey: 'korean' },
  { code: 'es', flag: '\uD83C\uDDEA\uD83C\uDDF8', nativeName: 'Español', nameKey: 'spanish' },
  { code: 'fr', flag: '\uD83C\uDDEB\uD83C\uDDF7', nativeName: 'Français', nameKey: 'french' },
  { code: 'de', flag: '\uD83C\uDDE9\uD83C\uDDEA', nativeName: 'Deutsch', nameKey: 'german' },
  { code: 'pt', flag: '\uD83C\uDDE7\uD83C\uDDF7', nativeName: 'Português', nameKey: 'portuguese' },
  { code: 'ru', flag: '\uD83C\uDDF7\uD83C\uDDFA', nativeName: 'Русский', nameKey: 'russian' }
];

globalThis.window.i18n = {
  currentLanguage() {
    return 'en';
  },
  getSupportedLanguages() {
    return mockLanguages;
  },
  t(key, replacements) {
    // Provide minimal fallback strings for common keys
    const fallbacks = {
      dueDate: 'Due Date',
      dueTime: 'Due Time',
      aiNetworkError: 'Network error occurred',
      aiNoContent: 'No content in response',
      aiRateLimitRetryAfter: 'Rate limited. Try again in {seconds} seconds',
      clearDate: 'Clear',
      todayDate: 'Today',
      todoSetDate: 'Set date',
      dueDateUpdatedTo: 'Due date updated to {date}',
      dueDateCleared: 'Due date cleared',
      todoEditTooltip: 'Edit Todo',
      todoEditRecurrence: 'Repeat',
      recurrenceNone: 'None',
      recurrenceDaily: 'Daily',
      recurrenceWeekly: 'Weekly',
      recurrenceMonthly: 'Monthly',
      todoDeleteTooltip: 'Delete Todo',
      todoSaveError: 'Failed to save todo changes. Your last action was not saved.',
      todoDeletedUndo: 'Todo deleted.',
      todosDeletedUndo: '{count} todos deleted.',
      todoDueCount: '{count} task due',
      todoDueCountPlural: '{count} tasks due',
      todoUndo: 'Undo',
      notesPlaceholder: 'Type your note here...',
      notesDeleteTooltip: 'Delete Note',
      notesSaveError: 'Failed to save note. Your changes were not saved.',
      copyFailed: 'Failed to copy text. Please select and copy manually.',
      copySuccess: 'Copied!',
      copyFailedShort: 'Failed',
      notesFilterAll: 'All',
      notesAddTag: 'Add tag',
      notesTagPlaceholder: 'Tag name...',
      notesRemoveTag: 'Remove tag',
      notesDragToReorder: 'Drag to reorder',
      notesPreviewTooltip: 'Preview',
      notesEditTooltip: 'Edit',
      notesEmpty: 'No notes yet. Click + to add one!',
      notesSearchPlaceholder: 'Search notes...',
      notesNoResults: 'No matching notes.',
      notesSemanticEnable: 'Enable semantic notes search',
      notesSemanticDesc: 'On-device Harrier model (~300MB) downloads once after opt-in for typo-tolerant, semantic matching.',
      notesSemanticDownloading: 'Downloading on-device model… {percent}%',
      notesSemanticReady: 'Semantic search ready (on-device).',
      notesSemanticError: 'Model failed to load. Check connection and retry.',
      notesSemanticDeleteError: 'Failed to delete the model. Check storage and try again.',
      notesSemanticCancel: 'Cancel download',
      notesSemanticDelete: 'Delete model',
      notesSemanticSearching: 'Semantic search…',
      notesSemanticLoading: 'Loading on-device model…',
      notesSemanticStarting: 'Starting download…',
      notesSemanticNotDownloaded: 'Model not downloaded yet. Toggle off and on to download.',
      notesSemanticPermissionDenied: 'Model download needs Hugging Face access, which was not granted.',
      exportNotes: 'Export',
      importNotes: 'Import',
      notesImportSuccess: 'Imported {count} notes successfully.',
      notesImportNoNew: 'No new notes to import.',
      notesImportInvalid: 'Invalid notes data. Please select a valid JSON file.',
      importReadError: 'Failed to read the selected file.',
      clearCompletedConfirmMessage: 'This will remove all completed todos. You can undo this for a few seconds after clearing.',
      cancel: 'Cancel',
      save: 'Save',
      create: 'Create',
      january: 'January',
      february: 'February',
      march: 'March',
      april: 'April',
      may: 'May',
      june: 'June',
      july: 'July',
      august: 'August',
      september: 'September',
      october: 'October',
      november: 'November',
      december: 'December',
      sunday: 'Su',
      monday: 'Mo',
      tuesday: 'Tu',
      wednesday: 'We',
      thursday: 'Th',
      friday: 'Fr',
      saturday: 'Sa',
      addTodoPlaceholder: 'Add a todo...',
      simpleMode: 'Simple',
      focusMode: 'Focus',
      focusModeExit: 'Exit Focus Mode',
      searchPlaceholder: 'Search or enter URL...',
      recentSearches: 'Recent searches',
      clearSearchHistory: 'Clear history',
      enableSearchHistory: 'Enable search history',
      newApp: 'New',
      renameApp: 'Rename',
      editApp: 'Edit',
      changeThumbnail: 'Change Thumbnail',
      deleteApp: 'Delete',
      createFolder: 'Create Folder',
      renameFolder: 'Rename Folder',
      deleteFolder: 'Delete Folder',
      moveToFolder: 'Move to Folder',
      removeFromFolder: 'Remove from Folder',
      sortAlphabetically: 'Sort Alphabetically',
      hideDefaultApp: 'Hide from Grid',
      filterAll: 'All',
      filterPending: 'Pending',
      filterCompleted: 'Completed',
      filterOverdue: 'Overdue',
      filterToday: 'Today',
      filterUpcoming: 'Upcoming',
      clearCompletedText: 'Clear Completed',
      emptyStateTitle: 'No todos yet. Add one above!',
      emptyStateDesc: 'Try adding due dates for better organization.',
      bulkActionsLabel: 'Bulk todo actions',
      bulkComplete: 'Mark complete',
      bulkDelete: 'Delete',
      selectedCount: '{count} selected',
      todoSelectAria: 'Select todo: {text}',
      aiAssistant: 'AI Assistant',
      aiPlaceholder: 'Ask me anything...',
      aiSaveError: 'Failed to save conversations. Your last action was not saved.',
      aiStorageFullError: 'Storage is full. Export or delete old conversations to free space.',
      aiConversationLoadError: 'Some saved conversations could not be loaded. A backup copy of the rejected data was kept.',
      aiNewChat: 'New Chat',
      aiSearchConversations: 'Search conversations...',
      aiConversations: 'Conversations',
      aiDeleteConfirmTitle: 'Delete Conversation?',
      aiDeleteConfirmMessage: 'This action cannot be undone. The entire conversation will be permanently removed.',
      aiGroundWithWeb: 'Ground with web',
      aiGroundWithWebDescription: 'Use live web results for current answers.',
      aiSources: 'Sources',
      aiSearchingWeb: 'Searching the web…',
      aiGroundingFallback: 'Web search is unavailable. Answering without live web data.',
      aiRegenerate: 'Regenerate',
      editTodo: 'Edit Todo',
      todoEditTitle: 'Edit Todo',
      todoEditText: 'Text',
      todoEditDetails: 'Details',
      todoDetailsToggle: 'Details',
      todoEditPriority: 'Priority',
      newAppTitle: 'Add New App',
      newAppDescription: 'Enter a website URL to add it to your apps',
      uploadBackground: 'Upload Background',
      uploadLiveBackground: 'Upload Live Background',
      renameAppTitle: 'Rename App',
      renameAppDescription: 'Enter a new name for this app',
      editAppTitle: 'Edit App',
      editAppDescription: 'Enter a new URL for this app',
      enterAppName: 'App name',
      changeThumbnailDescription: 'Enter an image URL for the app icon',
      enterIconUrl: 'https://example.com/icon.png',
      uploadImage: 'Upload image',
      thumbnailImageTooLarge: 'This image is too large. Please choose an image smaller than 1 MB.',
      deleteAppTitle: 'Delete App?',
      deleteAppMessage: 'This app will be permanently removed from your list.',
      general: 'General',
      background: 'Background',
      apps: 'Apps',
      clock: 'Clock',
      themes: 'Themes',
      language: 'Language',
      about: 'About',
      generalSettings: 'General',
      generalSettingsDesc: 'Configure basic app behavior',
      openNewTab: 'Open apps in a new tab',
      enableTodoList: 'Enable todo list',
      enableTodoStats: 'Enable daily stats',
      enablePomodoroStats: 'Enable focus stats',
      statsTitle: 'Stats',
      heatmapCellTitle: '$1$: $2$ completed',
      pomodoroHeatmapCellTitle: '$1$: $2$ sessions',
      pomodoroStatsTitle: 'Focus Stats',
      pomodoroSessionsToday: 'Sessions Today',
      pomodoroSessionsThisWeek: 'This Week',
      pomodoroMinutesToday: 'Minutes Today',
      pomodoroMinutesThisWeek: 'Minutes This Week',
      pomodoroStatsToggle: 'Focus stats',
      pomodoroStatsToggleAriaLabel: 'Toggle focus statistics panel',
      pomodoroStatsTotal: '30-Day Total',
      pomodoroStatsTrend: 'Trend vs Yesterday',
      pomodoroStatsBestDay: 'Best Day',
      pomodoroStatsRollingAvg: '7-Day Avg (sessions/day)',
      pomodoroStatsByTodo: 'Minutes by Task This Week',
      pomodoroStatsExport: 'Export CSV',
      pomodoroStatsSessionsUnit: 'sessions',
      pomodoroStatsExportSuccess: 'Focus stats download started.',
      pomodoroStatsSaveError: 'Failed to save focus stats. Your last action was not saved.',
      pomodoroStartFocus: 'Start Focus',
      pomodoroStopFocus: 'Stop Focus',
      pomodoroWorkComplete: 'Focus session complete!',
      pomodoroWorkCompleteNoTaskBody: 'Time for a break.',
      clearStats: 'Clear Stats',
      completedToday: 'Completed Today',
      completedThisWeek: 'This Week',
      currentStreak: 'Current Streak',
      longestStreak: 'Longest Streak',
      last30Days: 'Last 30 Days',
      todoStatsTotal: '30-Day Total',
      todoStatsTrend: 'Trend vs Yesterday',
      todoStatsBestDay: 'Best Day',
      todoStatsRollingAvg: '7-Day Avg (completions/day)',
      todoStatsExport: 'Export CSV',
      todoStatsExportSuccess: 'Todo stats download started.',
      eyeCareReminderEnabled: 'Enable eye-care reminder',
      eyeCareReminderDescription: 'Follow the 20-20-20 rule with a gentle break prompt while this tab is visible.',
      eyeCareReminderInterval: 'Break interval',
      eyeCareReminderInterval15: '15 minutes',
      eyeCareReminderInterval20: '20 minutes',
      eyeCareReminderInterval30: '30 minutes',
      eyeCareReminderInterval45: '45 minutes',
      eyeCareReminderInterval60: '60 minutes',
      eyeCareReminderBrowserNotification: 'Browser notification',
      eyeCareReminderTitle: 'Eye-care break',
      eyeCareReminderCountdown: 'Look at something 20 feet away for 20 seconds',
      eyeCareReminderFinished: 'Break complete. Ready when you are.',
      eyeCareReminderSkip: 'Skip',
      eyeCareReminderDone: 'Done',
      eyeCareReminderNotificationBody: 'Look at something 20 feet away for 20 seconds.',
      backgroundSettingsDesc: 'Choose your background image',
      liveBackground: 'Live Background',
      liveBackgroundSettingsDesc: 'Choose an animated background video',
      playbackControls: 'Playback',
      rotationOptions: 'Options',
      bgRotation: 'Rotation',
      bgRotationDesc: 'Automatically cycle through backgrounds',
      bgRotationToggle: 'Enable background rotation',
      bgRotationInterval: 'Change every',
      bgRotation5min: '5 minutes',
      bgRotation15min: '15 minutes',
      bgRotation30min: '30 minutes',
      bgRotation1hour: '1 hour',
      bgRotationHourly: 'Every hour on the hour',
      bgRotationDaily: 'Daily',
      bgRotationNewtab: 'Every new tab',
      bgRotationPicker: 'Select backgrounds to rotate',
      bgRotationNext: 'Next Background',
      appGridSaveError: 'Failed to save app changes. Your last action was not saved.',
      gameStatsSaveError: 'Failed to save game statistics. Your latest score was not saved.',
      gameStatsLoadError: 'Game statistics could not be read.',
      gameSavesLoadError: 'Saved game progress could not be read.',
      gameSavesSaveError: 'Failed to save game progress. Your latest run was not saved.',
      shortcutSaveError: 'Failed to save shortcut changes. Your last action was not saved.',
      featureToggleSaveError: 'Failed to save this setting. Your last action was not saved.',
      bgRotationSaveError: 'Failed to save background rotation settings. Your last action was not saved.',
      onboardingSaveError: 'Failed to save onboarding completion. Your progress was kept so you can retry.',
      iconStyle: 'Icon Style',
      iconStyleDesc: 'Choose the shape and appearance of your app icons',
      iconSize: 'Icon Size',
      iconSizeDesc: 'Adjust the size of your app icons',
      size: 'Size',
      resetSize: 'Reset Size',
      clockSettings: 'Clock & Date Style',
      clockSettingsDesc: 'Customize the appearance of your clock and date display',
      color: 'Color',
      font: 'Font',
      clockFormat: 'Time Format',
      clockFormatAuto: 'Locale Default',
      clockFormat12Hour: '12-Hour',
      clockFormat24Hour: '24-Hour',
      resetStyle: 'Reset Style',
      dateSettings: 'Date Style',
      dateSettingsDesc: 'Customize the appearance of your date display',
      dateFormat: 'Date Format',
      dateFormatAuto: 'Locale Default',
      dateFormatLong: 'Long',
      dateFormatCompact: 'Compact',
      dateFormatNumeric: 'Numeric',
      themeSettings: 'Theme',
      themeSettingsDesc: 'Choose your preferred interface theme',
      dark: 'Dark',
      light: 'Light',
      system: 'System',
      languageSettings: 'Language',
      languageSettingsDesc: 'Choose your preferred language',
      english: 'English',
      chinese: '中文 (Chinese)',
      japanese: 'Japanese',
      korean: 'Korean',
      spanish: 'Spanish',
      french: 'French',
      german: 'German',
      portuguese: 'Portuguese',
      russian: 'Russian',
      aboutSettings: 'About',
      aboutSettingsDesc: 'About this extension',
      project: 'Project',
      createdBy: 'Created by',
      openSource: 'Open source project',
      versionLabel: 'Version',
      onboardingTour: 'Onboarding Tour',
      restartTour: 'Restart Tour',
      tourDesc: 'Take the tour again to learn about features',
      startTour: 'Start Tour',
      repository: 'Repository',
      viewSource: 'View source on GitHub',
      updates: 'Updates',
      enableUpdates: 'Enable update checks',
      checkNow: 'Check Now',
      checking: 'Checking...',
      updateDesc: 'Check for updates manually or enable automatic checks',
      updateNotificationBody: 'New-Tab v{version} is now available.',
      updateNotificationViewRelease: 'View Release',
      updateManualNewVersion: 'New version v{version} is available!',
      copyMottoCopied: 'Copied',
      copyMottoFailed: 'Failed to copy',
      todoList: 'Todo List',
      todoApp: 'Todo',
      clearCompletedConfirmTitle: 'Clear Completed Todos?',
      validationPleaseEnter: 'Please enter a URL or search query',
      validationInvalidAppears: 'This URL appears to be invalid. Press Enter to Create',
      validationMissingHostname: 'Invalid URL: missing hostname',
      validationInvalidChars: 'Invalid URL: hostname contains invalid characters',
      validationTldTooShort: 'Invalid URL: top-level domain too short',
      validationIncompleteDomain: 'Invalid URL: incomplete domain name',
      validationIpOutOfRange: 'Invalid URL: IP address out of range',
      validationValid: 'Valid URL',
      validationMalformed: 'Malformed URL',
      validationSearchUnavailable: 'Search is unavailable in this browser.',
      enableReminders: 'Enable reminders',
      reminderLeadTime: 'Remind before due',
      reminderLeadTimeAtDue: 'At due time',
      reminderLeadTime5min: '5 minutes before',
      reminderLeadTime15min: '15 minutes before',
      reminderLeadTime30min: '30 minutes before',
      reminderLeadTime1hour: '1 hour before',
      reminderLeadTime1day: '1 day before',
      priorityLow: 'Low',
      priorityMedium: 'Medium',
      priorityHigh: 'High',
      priorityLowTitle: 'Low Priority',
      priorityMediumTitle: 'Medium Priority',
      priorityHighTitle: 'High Priority',
      todoSortLabel: 'Sort',
      todoSortManual: 'Manual',
      todoSortDue: 'Due date',
      todoSortPriority: 'Priority',
      todoSortCreated: 'Created',
      todoSortAz: 'A-Z',
      todoSearchPlaceholder: 'Search todos...',
      todoNoResults: 'No matching todos.',
      shortcutFocusSearch: 'Focus Search',
      shortcutOpenSettings: 'Open Settings',
      shortcutToggleFocusMode: 'Toggle Focus Mode',
      shortcutToggleSimpleMode: 'Toggle Simple Mode',
      shortcutToggleTodo: 'Toggle Todo List',
      shortcutToggleNotes: 'Toggle Notes',
      shortcutOpenAi: 'Open AI Assistant',
      shortcutCloseModal: 'Close Modal / Dialog',
      shortcutPressAKey: 'Press a key...',
      shortcutAppLaunch: 'Launch apps with Alt+1…9',
      shortcuts: 'Shortcuts',
      keyboardShortcuts: 'Keyboard Shortcuts',
      keyboardShortcutsDesc: 'Customize keyboard shortcuts for quick actions',
      resetToDefaults: 'Reset to Defaults',
      resetShortcuts: 'Reset Shortcuts',
      weather: 'Weather',
      weatherSettings: 'Weather',
      weatherSettingsDesc: 'Configure weather widget display',
      enableWeatherWidget: 'Enable weather widget',
      weatherUnit: 'Temperature Unit',
      weatherCelsius: 'Celsius',
      weatherFahrenheit: 'Fahrenheit',
      weatherLocation: 'Location',
      weatherAutoDetect: 'Auto-detect',
      weatherManual: 'Manual',
      weatherCityPlaceholder: 'City name',
      weatherRefresh: 'Refresh Weather',
      weatherLoading: 'Loading...',
      weatherError: 'Unable to load weather',
      weatherEnterCity: 'Enter a city name',
      weatherUnknownLocation: 'Unknown location',
      weatherLocationUnavailable: 'Location unavailable',
      weatherLocationNotFound: 'City not found',
      weatherApp: 'Weather',
      weatherForecast: '7-Day Forecast',
      weatherFeelsLike: 'Feels like',
      weatherWind: 'Wind',
      weatherWindKmh: 'km/h',
      weatherWindMph: 'mph',
      weatherHumidity: 'Humidity',
      weatherHigh: 'High',
      weatherLow: 'Low',
      weatherWidgetCloseLabel: 'Close weather widget',
      enableFocusMode: 'Enable focus mode',
      todoSubtasks: 'Subtasks',
      todoAddSubtask: 'Add subtask...',
      todoSubtaskDelete: 'Delete subtask',
      todoSubtaskToggleAria: 'Toggle subtask: {text}',
      todoSubtaskAria: 'Subtask: {text}',
      todoSubtaskUntitled: 'Untitled',
      bootstrapErrorTitle: 'Extension failed to load',
      bootstrapErrorDesc: 'The following module(s) could not be loaded:',
      bootstrapErrorHint: 'If the problem persists, reinstall the extension.',
      bootstrapErrorReload: 'Reload',
      searchWith: 'Search with',
      searchProviderGoogle: 'Google',
      searchProviderBing: 'Bing',
      searchProviderDuckDuckGo: 'DuckDuckGo',
      searchProviderWikipedia: 'Wikipedia',
      searchProviderYouTube: 'YouTube',
      searchProviders: 'Search providers',
      searchProvidersDesc: 'Add custom search engines with a name and URL template',
      searchProviderNamePlaceholder: 'Name (e.g. Kagi)',
      searchProviderUrlPlaceholder: 'https://example.com/search?q={query}',
      searchProviderAdd: 'Add',
      searchProvidersEmpty: 'No custom providers yet',
      searchProviderRemove: 'Remove',
      searchProviderRemoveLabel: 'Remove {name}',
      searchProviderInvalidName: 'Enter a name for the search provider.',
      searchProviderInvalidUrl: 'Enter a valid URL with {query} and http(s).',
      dataImportLateWriteFailure: 'Some imported data failed to save after the import finished.',
      dataExportMediaSkipped: 'Backup created, but some custom background media could not be included.',
      dataImportInvalidCustomBackgrounds: 'The backup contains invalid custom background data.',
      dataImportInvalidMedia: 'A custom background in this backup has invalid media data.',
      dataImportMediaTooLarge: 'A custom background in this backup exceeds the size limit.',
      searchProviderSaveError: 'Failed to save search provider changes. Your last action was not saved.',
      searchProviderNameAriaLabel: 'Provider name',
      searchProviderUrlAriaLabel: 'Search URL template',
      removeTimezone: 'Remove',
      removeTimezoneLabel: 'Remove {city} time zone',
      timezoneMoreResults: '{shown} of {total} time zones',
      gamesScore: 'Score',
      gamesLevel: 'Level',
      gamesPlay: 'Play',
      gamesContinue: 'Continue',
      gamesSaved: 'Saved',
      gamesDpad: 'Direction pad',
      gamesDpadUp: 'Up',
      gamesDpadDown: 'Down',
      gamesDpadLeft: 'Left',
      gamesDpadRight: 'Right',
      gamesKeymap: 'Steering keys',
      gamesKeymapWasd: 'Arrow keys + WASD',
      gamesKeymapIjkl: 'IJKL',
      gamesKeymapNumpad: 'Numpad',
      gamesFps: 'Show FPS in games',
      liquidGlass: 'Liquid Glass',
      accessibilityCalendar: 'Calendar',
      accessibilityApp: 'App',
      accessibilityAppActions: 'App actions',
      accessibilitySelected: 'selected',
      accessibilityPickedUp: '{name} picked up.',
      accessibilityMoved: '{name} moved.',
      accessibilityNotMoved: '{name} was not moved.',
      accessibilityMoveCancelled: 'Move cancelled.',
      accessibilityFilter: 'Filter: {label}.',
      accessibilityTodoListUpdated: 'Todo list updated. {count} items shown.',
      accessibilityTodoListUpdatedOne: 'Todo list updated. {count} item shown.',
      releaseNotes054TodoMultiSelect: 'Added multi-select to the Todo list with bulk complete and delete',
      releaseNotes054ToolbarIcon: 'The toolbar extension icon now opens the new tab page',
      releaseNotes054GamesAppGrid: 'Games can now be configured in the app grid like any other app',
      releaseNotes054FasterStartup: 'Faster startup and smoother app-grid, clock, and stats updates',
      releaseNotes054AiChatHistory: 'AI chat history no longer gets wiped by a bad record, a full storage, or cross-tab saves',
      releaseNotes054ShortcutLabels: 'Fixed shortcut rebinding staying armed after closing Settings, and labels not updating after a language switch',
      releaseNotes054OnboardingFreeze: 'Fixed the onboarding tour freezing when it opens the Settings modal',
      releaseNotes054WeatherSpinner: 'Fixed the Weather app showing a permanent spinner after a failed refresh',
      releaseNotes053FasterAnimations: 'Sped up settings modal/tab animations and Games keyboard responsiveness',
      releaseNotes053UnifiedToasts: 'Unified in-app notifications into one top-middle toast style',
      releaseNotes053WeatherStandalone: 'The Weather app now works without the weather widget enabled',
      releaseNotes053OfflineChatFixes: 'Fixed offline chat misfires, crashes from certain words, and stuck streaming bubbles after a restart',
      releaseNotes053OpenRouterTimeouts: 'Fixed OpenRouter timeouts cutting off long AI answers mid-stream',
      releaseNotes053DuckDuckGoSuggestions: 'Fixed DuckDuckGo search suggestions never appearing',
      releaseNotes053UntranslatedLabels: 'Fixed untranslated Todo and app dialog labels on non-English languages',
      releaseNotes053ExportKeepsScheduling: 'Settings export/import now keeps focus mode and auto-theme scheduling',
      releaseNotes052PacmanGame: 'Added a Pac-Man maze game to the Games hub',
      releaseNotes052BackgroundOverlays: 'Added dim, blur, and tint background overlays for readability',
      releaseNotes052Glassmorphism: 'Applied glassmorphism styling to Todo and Notes in the light theme',
      releaseNotes052DeleteFromRow: 'Added the option to delete apps straight from the row',
      releaseNotes052SaveFailureFeedback: 'Fixed saves that reported success after storage failures',
      releaseNotes051SearchSuggestions: 'Added search suggestions with bang shortcuts and keyboard provider switching',
      releaseNotes051WebGroundedAi: 'Added web-grounded AI answers with cited sources',
      releaseNotes051TodoDueTimes: 'Added todo due times with timed reminders and minute-accurate overdue states',
      releaseNotes051CrossTabSync: 'Kept todos, notes, and AI data in sync across open tabs',
      releaseNotes051UnsafeUrlSchemes: 'Blocked unsafe custom app URL schemes',
      releaseNotes050GamesHub: 'Added a built-in Games hub with Snake, 2048, Memory Match, and Flappy Bird',
      releaseNotes050PomodoroTimer: 'Added a Pomodoro focus timer with configurable work and break durations',
      releaseNotes050FocusStats: 'Added focus-session statistics with weekly breakdowns and heatmaps',
      releaseNotes050MultiTimezoneClocks: 'Added support for multiple time zone clocks',
      releaseNotes050HourlyForecast: 'Added an hourly weather forecast with rain probabilities',
      releaseNotes048FocusModeLayout: 'Added a focus-mode layout and shortcut',
      releaseNotes048EyeCareReminders: 'Added configurable eye-care break reminders',
      releaseNotes048FocusStatsDashboard: 'Added a daily focus-stats dashboard for todos',
      releaseNotes048SearchQuickLaunch: 'Added a web-search quick-launch bar with keyboard shortcuts',
      releaseNotes048SearchHistoryToggle: 'Added a search-history toggle',
      releaseNotes048WhatsNewSummary: 'Added a What’s New summary after extension updates',
      releaseNotes047BackgroundTabCards: 'Redesigned the Background tab with a card-based layout',
      releaseNotes047TodoSubtasks: 'Added subtasks and checklists to todo items',
      releaseNotes047ThemeScheduling: 'Added automatic theme scheduling by time of day',
      releaseNotes047MarkdownPreview: 'Added a markdown preview toggle for notes',
      releaseNotes047SettingsImportExport: 'Added full settings import and export support',
      releaseNotes047MultiDayForecast: 'Added a multi-day weather forecast',
      releaseNotes047CustomShortcuts: 'Added customizable keyboard shortcuts',
      releaseNotes047BackgroundRotation: 'Added background rotation and scheduling',
      releaseNotes047TodoPriority: 'Added configurable todo priority levels',
      releaseNotesFallback: 'Check the full changelog for everything included in this update.',
      whatsNew: 'What\'s New'
    };
    let message = fallbacks[key] || key;
    if (replacements && typeof replacements === 'object') {
      Object.entries(replacements).forEach(([placeholder, value]) => {
        message = message.replaceAll(`{${placeholder}}`, () => value);
      });
    }
    return message;
  },
  applyLanguage() {}
};

// ------------------------------------------------------------------
// Minimal DOM stubs for scripts that query the DOM on load
// ------------------------------------------------------------------
const createStubElement = (tag, id) => {
  const el = document.createElement(tag);
  if (id) el.id = id;
  return el;
};

// Pre-populate commonly queried DOM elements so scripts don't throw on load
document.body.appendChild(createStubElement('div', 'clock-time'));
document.body.appendChild(createStubElement('span', 'date'));
document.body.appendChild(createStubElement('div', 'motto-text'));
document.body.appendChild(createStubElement('div', 'motto-container'));
document.body.appendChild(createStubElement('div', 'todo-list'));
// Mirrors the New-Tab.html empty-state markup (issue #1060) so the
// "no todos yet" vs "no matching todos" copy is testable.
const emptyStateStub = createStubElement('div', 'empty-state');
emptyStateStub.className = 'empty-state';
emptyStateStub.innerHTML = `
  <p data-i18n="emptyStateTitle">No todos yet. Add one above!</p>
  <small data-i18n="emptyStateDesc">Try adding due dates for better organization.</small>
`;
document.body.appendChild(emptyStateStub);
document.body.appendChild(createStubElement('div', 'progress-ring-fill'));
document.body.appendChild(createStubElement('span', 'progress-text'));
document.body.appendChild(createStubElement('span', 'badge-all'));
document.body.appendChild(createStubElement('span', 'badge-pending'));
document.body.appendChild(createStubElement('span', 'badge-completed'));
document.body.appendChild(createStubElement('span', 'badge-overdue'));
document.body.appendChild(createStubElement('span', 'badge-today'));
document.body.appendChild(createStubElement('span', 'badge-upcoming'));
document.body.appendChild(createStubElement('span', 'todo-count'));
document.body.appendChild(createStubElement('div', 'calendar-month'));
document.body.appendChild(createStubElement('div', 'calendar-year'));
document.body.appendChild(createStubElement('div', 'calendar-days'));
document.body.appendChild(createStubElement('button', 'prev-month'));
document.body.appendChild(createStubElement('button', 'next-month'));

// Custom date picker stubs (issue #810): without these, CustomDatePicker
// binds with a null trigger and no click listener is ever attached.
document.body.appendChild(createStubElement('button', 'date-picker-trigger'));
document.body.appendChild(createStubElement('span', 'selected-date-text'));
document.body.appendChild(createStubElement('input', 'todo-due-date'));
document.body.appendChild(createStubElement('input', 'todo-due-time'));
document.body.appendChild(createStubElement('div', 'custom-calendar'));
document.body.appendChild(createStubElement('button', 'clear-date'));
document.body.appendChild(createStubElement('button', 'today-date'));

// Search provider bar stub
const providerBar = document.createElement('div');
providerBar.id = 'search-provider-bar';
providerBar.className = 'search-provider-bar';
providerBar.innerHTML = `
  <button type="button" class="search-provider-btn active" data-provider="google" title="Google" aria-label="Search with Google"></button>
  <button type="button" class="search-provider-btn" data-provider="bing" title="Bing" aria-label="Search with Bing"></button>
  <button type="button" class="search-provider-btn" data-provider="duckduckgo" title="DuckDuckGo" aria-label="Search with DuckDuckGo"></button>
  <button type="button" class="search-provider-btn" data-provider="wikipedia" title="Wikipedia" aria-label="Search with Wikipedia"></button>
  <button type="button" class="search-provider-btn" data-provider="youtube" title="YouTube" aria-label="Search with YouTube"></button>
`;
document.body.appendChild(providerBar);

// Clear-completed dialog with required children
const clearDialog = document.createElement('div');
clearDialog.id = 'clear-completed-dialog';
clearDialog.innerHTML = `
  <div class="ai-confirm-overlay"></div>
  <div class="ai-confirm-content">
    <p class="ai-confirm-message"></p>
    <div class="ai-confirm-actions">
      <button class="ai-confirm-cancel">Cancel</button>
      <button id="clear-completed-confirm">Clear</button>
    </div>
  </div>
`;
document.body.appendChild(clearDialog);

// Import-todos dialog with required children
const importDialog = document.createElement('div');
importDialog.id = 'import-todos-dialog';
importDialog.innerHTML = `
  <div class="ai-confirm-overlay"></div>
  <div class="ai-confirm-content">
    <p class="ai-confirm-message"></p>
    <div class="ai-confirm-actions">
      <button class="ai-confirm-cancel">Cancel</button>
      <button id="import-merge-btn">Merge</button>
      <button id="import-replace-btn">Replace</button>
    </div>
  </div>
`;
document.body.appendChild(importDialog);

// Data import/export elements with required children
const dataImportFileInput = document.createElement('input');
dataImportFileInput.type = 'file';
dataImportFileInput.id = 'data-import-file';
document.body.appendChild(dataImportFileInput);

const dataImportDialog = document.createElement('div');
dataImportDialog.id = 'data-import-dialog';
dataImportDialog.innerHTML = `
  <div class="ai-confirm-overlay"></div>
  <div class="ai-confirm-content">
    <p class="ai-confirm-message"></p>
    <div class="ai-confirm-actions">
      <button class="ai-confirm-cancel">Cancel</button>
      <button id="data-import-merge-btn">Merge</button>
      <button id="data-import-replace-btn">Replace</button>
    </div>
  </div>
`;
document.body.appendChild(dataImportDialog);

// Edit modal stubs
document.body.appendChild(createStubElement('div', 'todo-edit-modal'));
document.body.appendChild(createStubElement('input', 'todo-edit-text'));
document.body.appendChild(createStubElement('textarea', 'todo-edit-details'));
document.body.appendChild(createStubElement('select', 'todo-edit-priority'));
const recurrenceSelect = createStubElement('select', 'todo-edit-recurrence');
['', 'daily', 'weekly', 'monthly'].forEach(value => {
  const option = document.createElement('option');
  option.value = value;
  recurrenceSelect.appendChild(option);
});
document.body.appendChild(recurrenceSelect);
document.body.appendChild(createStubElement('button', 'todo-edit-close'));
document.body.appendChild(createStubElement('button', 'todo-edit-cancel'));
document.body.appendChild(createStubElement('button', 'todo-edit-save'));
const subtasksSection = createStubElement('div', 'todo-edit-subtasks-section');
document.body.appendChild(subtasksSection);
const subtasksList = createStubElement('div', 'todo-edit-subtasks-list');
document.body.appendChild(subtasksList);
const subtaskInput = createStubElement('input', 'todo-edit-subtask-input');
document.body.appendChild(subtaskInput);

// Priority filter badge stubs
document.body.appendChild(createStubElement('span', 'badge-high'));
document.body.appendChild(createStubElement('span', 'badge-medium'));
document.body.appendChild(createStubElement('span', 'badge-low'));

document.body.appendChild(createStubElement('div', 'settings-modal'));
document.body.appendChild(createStubElement('div', 'weather-app-modal'));
document.body.appendChild(createStubElement('div', 'weather-app-body'));
document.body.appendChild(createStubElement('div', 'weather-widget'));
document.body.appendChild(createStubElement('dialog', 'games-app-modal'));
document.body.appendChild(createStubElement('div', 'games-hub-content'));
document.body.appendChild(createStubElement('div', 'games-game-container'));
document.body.appendChild(createStubElement('input', 'games-enabled-setting'));
const gamesKeymapSelect = createStubElement('select', 'games-keymap-setting');
['wasd', 'ijkl', 'numpad'].forEach(value => {
  const option = document.createElement('option');
  option.value = value;
  gamesKeymapSelect.appendChild(option);
});
document.body.appendChild(gamesKeymapSelect);
document.body.appendChild(createStubElement('input', 'games-fps-setting'));
document.body.appendChild(createStubElement('input', 'weather-enabled-setting'));
document.body.appendChild(createStubElement('input', 'weather-unit-celsius'));
document.body.appendChild(createStubElement('input', 'weather-unit-fahrenheit'));
document.body.appendChild(createStubElement('input', 'weather-mode-auto'));
document.body.appendChild(createStubElement('input', 'weather-mode-manual'));
document.body.appendChild(createStubElement('input', 'weather-manual-city'));
document.body.appendChild(createStubElement('div', 'weather-manual-group'));
document.body.appendChild(createStubElement('button', 'weather-refresh-btn'));
document.body.appendChild(createStubElement('input', 'clock-color-picker'));
document.body.appendChild(createStubElement('select', 'clock-font-picker'));
document.body.appendChild(createStubElement('select', 'clock-format-picker'));
document.body.appendChild(createStubElement('input', 'date-color-picker'));
document.body.appendChild(createStubElement('select', 'date-font-picker'));
document.body.appendChild(createStubElement('select', 'date-format-picker'));
document.body.appendChild(createStubElement('input', 'todo-enabled-setting'));
document.body.appendChild(createStubElement('input', 'motto-enabled-setting'));
document.body.appendChild(createStubElement('input', 'search-box-enabled-setting'));
document.body.appendChild(createStubElement('input', 'todo-reminder-enabled-setting'));
document.body.appendChild(createStubElement('input', 'todo-stats-enabled-setting'));
document.body.appendChild(createStubElement('input', 'pomodoro-stats-enabled-setting'));
document.body.appendChild(createStubElement('input', 'focus-mode-setting'));
document.body.appendChild(createStubElement('input', 'eye-care-enabled-setting'));
document.body.appendChild(createStubElement('input', 'eye-care-browser-notification-setting'));
const leadTimeSelect = document.createElement('select');
leadTimeSelect.id = 'todo-reminder-lead-time';
document.body.appendChild(leadTimeSelect);
const eyeCareIntervalSelect = document.createElement('select');
eyeCareIntervalSelect.id = 'eye-care-interval-setting';
eyeCareIntervalSelect.innerHTML = `
  <option value="15">15 minutes</option>
  <option value="20">20 minutes</option>
  <option value="30">30 minutes</option>
  <option value="45">45 minutes</option>
  <option value="60">60 minutes</option>
`;
document.body.appendChild(eyeCareIntervalSelect);
document.body.appendChild(createStubElement('div', 'eye-care-interval-option'));
document.body.appendChild(createStubElement('div', 'eye-care-browser-notification-option'));
document.body.appendChild(createStubElement('div', 'background-container'));
document.body.appendChild(createStubElement('img', 'bg-thumbnail'));
document.body.appendChild(createStubElement('img', 'bg-full'));
document.body.appendChild(createStubElement('img', 'bg-transition-overlay'));
document.body.appendChild(createStubElement('video', 'bg-video'));
document.body.appendChild(createStubElement('button', 'focus-mode-indicator'));

// Todo elements required for initTodo to run
document.body.appendChild(createStubElement('input', 'todo-input'));
document.body.appendChild(createStubElement('button', 'add-todo-btn'));
// Sort selector stub mirroring the markup in New-Tab.html (issue #1013)
const todoSortSelect = createStubElement('select', 'todo-sort-select');
['manual', 'due', 'priority', 'created', 'az'].forEach(value => {
  const option = document.createElement('option');
  option.value = value;
  todoSortSelect.appendChild(option);
});
todoSortSelect.value = 'due';
document.body.appendChild(todoSortSelect);
const todoFilters = document.createElement('div');
todoFilters.className = 'todo-filters';
// Toolbar search input (issue #1060) mirroring the New-Tab.html markup.
const todoSearchInput = createStubElement('input', 'todo-search');
todoSearchInput.className = 'todo-search-input';
todoSearchInput.type = 'search';
todoSearchInput.placeholder = 'Search todos...';
todoSearchInput.setAttribute('data-i18n', 'todoSearchPlaceholder');
todoSearchInput.setAttribute('data-i18n-aria-label', 'todoSearchPlaceholder');
todoFilters.appendChild(todoSearchInput);
document.body.appendChild(todoFilters);

// Bulk selection toolbar stubs mirroring the markup in New-Tab.html (issue #942)
const bulkActions = document.createElement('div');
bulkActions.id = 'bulk-actions';
bulkActions.className = 'bulk-actions';
bulkActions.innerHTML = `
  <span id="selected-count" aria-live="polite"></span>
  <button type="button" class="bulk-btn" id="bulk-complete">Mark complete</button>
  <button type="button" class="bulk-btn danger" id="bulk-delete">Delete</button>
`;
document.body.appendChild(bulkActions);

// Todo stats elements
document.body.appendChild(createStubElement('button', 'todo-stats-toggle'));
document.body.appendChild(createStubElement('div', 'todo-stats-panel'));
document.body.appendChild(createStubElement('span', 'todo-stats-today'));
document.body.appendChild(createStubElement('span', 'todo-stats-week'));
document.body.appendChild(createStubElement('span', 'todo-stats-current-streak'));
document.body.appendChild(createStubElement('span', 'todo-stats-longest-streak'));
document.body.appendChild(createStubElement('div', 'todo-stats-heatmap'));
document.body.appendChild(createStubElement('button', 'todo-stats-clear'));
document.body.appendChild(createStubElement('span', 'todo-stats-total'));
document.body.appendChild(createStubElement('span', 'todo-stats-trend'));
document.body.appendChild(createStubElement('span', 'todo-stats-best-day'));
document.body.appendChild(createStubElement('span', 'todo-stats-rolling-avg'));
document.body.appendChild(createStubElement('button', 'todo-stats-export'));

// Pomodoro stats elements
document.body.appendChild(createStubElement('button', 'pomodoro-stats-toggle'));
document.body.appendChild(createStubElement('div', 'pomodoro-stats-panel'));
document.body.appendChild(createStubElement('span', 'pomodoro-stats-today'));
document.body.appendChild(createStubElement('span', 'pomodoro-stats-week'));
document.body.appendChild(createStubElement('span', 'pomodoro-stats-today-minutes'));
document.body.appendChild(createStubElement('span', 'pomodoro-stats-week-minutes'));
document.body.appendChild(createStubElement('div', 'pomodoro-stats-heatmap'));
document.body.appendChild(createStubElement('button', 'pomodoro-stats-clear'));
document.body.appendChild(createStubElement('span', 'pomodoro-stats-total'));
document.body.appendChild(createStubElement('span', 'pomodoro-stats-trend'));
document.body.appendChild(createStubElement('span', 'pomodoro-stats-best-day'));
document.body.appendChild(createStubElement('span', 'pomodoro-stats-rolling-avg'));
document.body.appendChild(createStubElement('div', 'pomodoro-stats-by-todo'));
document.body.appendChild(createStubElement('button', 'pomodoro-stats-export'));
document.body.appendChild(createStubElement('input', 'custom-search-provider-name'));
document.body.appendChild(createStubElement('input', 'custom-search-provider-url'));
document.body.appendChild(createStubElement('input', 'custom-search-provider-suggestions-url'));
document.body.appendChild(createStubElement('button', 'custom-search-provider-add-btn'));
document.body.appendChild(createStubElement('div', 'custom-search-providers-list'));
document.body.appendChild(createStubElement('div', 'custom-search-providers-empty'));
document.body.appendChild(createStubElement('div', 'custom-search-provider-feedback'));

// Notes elements required for initNotes to run
const notesSection = document.createElement('div');
notesSection.className = 'notes-section';
notesSection.innerHTML = `
  <div class="notes-header">
    <h3 class="notes-title">Notes</h3>
    <div class="notes-header-actions">
      <button class="quick-action-btn" id="export-notes"><span>Export</span></button>
      <button class="quick-action-btn" id="import-notes"><span>Import</span></button>
      <input type="file" id="notes-import-file" accept=".json" style="display:none">
      <button id="add-note-btn" class="notes-add-btn">+</button>
    </div>
  </div>
      <div class="notes-search-wrapper">
      <input id="notes-search" class="notes-search-input" type="search" data-i18n="notesSearchPlaceholder" data-i18n-aria-label="notesSearchPlaceholder" placeholder="Search notes..." autocomplete="off" spellcheck="false" aria-label="Search notes" />
    </div>
    <div class="notes-tag-filter" id="notes-tag-filter"></div>
  <div class="notes-semantic-status" id="notes-semantic-status" hidden aria-live="polite"></div>
  <div class="notes-related" id="notes-related" hidden></div>
  <div class="notes-duplicate-hint" id="notes-duplicate-hint" hidden role="status"></div>
  <div class="notes-list" id="notes-list"></div>
  <div class="notes-empty" id="notes-empty"><p>No notes yet.</p></div>
`;
document.body.appendChild(notesSection);

// Semantic settings stubs (issue #1186) mirroring New-Tab.html.
const semanticToggle = createStubElement('input', 'notes-semantic-enabled-setting');
semanticToggle.type = 'checkbox';
document.body.appendChild(semanticToggle);
const semanticProgress = createStubElement('progress', 'notes-semantic-progress');
semanticProgress.max = 100;
semanticProgress.value = 0;
semanticProgress.hidden = true;
document.body.appendChild(semanticProgress);
const semanticCancel = createStubElement('button', 'notes-semantic-cancel');
semanticCancel.hidden = true;
document.body.appendChild(semanticCancel);
const semanticDelete = createStubElement('button', 'notes-semantic-delete');
semanticDelete.hidden = true;
document.body.appendChild(semanticDelete);
document.body.appendChild(createStubElement('div', 'notes-semantic-settings-status'));

// ------------------------------------------------------------------
// Reset between test files
// ------------------------------------------------------------------
beforeAll(() => {
  localStorage.clear();
});

beforeEach(() => {
  localStorage.clear();
  document.querySelectorAll('.toast-notification, .search-validation-feedback, .inline-date-picker')
    .forEach(el => el.remove());
  // Reset optional host permissions granted via chrome.permissions.request
  // so suggestion-permission tests start from a clean slate.
  if (globalThis.chrome && chrome.permissions && chrome.permissions._granted) {
    chrome.permissions._granted = {};
  }
});




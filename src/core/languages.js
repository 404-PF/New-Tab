// src/core/languages.js - Internationalization support

const GAMES_TRANSLATION_KEYS = [
  'games',
  'enableGames',
  'gamesPlay',
  'gamesContinue',
  'gamesSaved',
  'gamesBack',
  'gamesScore',
  'gamesHighScore',
  'gamesBestMoves',
  'gamesMoves',
  'gamesTime',
  'gamesGameOver',
  'gamesYouWin',
  'gamesPaused',
  'gamesPressSpace',
  'gamesPressSpaceOrTap',
  'gamesNoGames',
  'gamesDisabled',
  'gamesSnake',
  'gamesSnakeDesc',
  'gamesSnakeControls',
  'games2048',
  'games2048Desc',
  'games2048Controls',
  'gamesMemory',
  'gamesMemoryDesc',
  'gamesMemoryControls'
];

// Every games key a supported locale must resolve, including the keys that live
// in per-language maps (gamesLevel, gamesReady, gamesReadyStart, gamesStart)
// rather than in GAMES_TRANSLATION_KEYS. Exported as window.i18n.gamesTranslationKeys
// so completeness tests iterate the same list the source uses and cannot drift
// from it.
const GAMES_ALL_TRANSLATION_KEYS = GAMES_TRANSLATION_KEYS.concat([
  'gamesLevel',
  'gamesReady',
  'gamesReadyStart',
  'gamesStart',
  'gamesFlappyBird',
  'gamesFlappyBirdDesc',
  'gamesFlappyBirdControls',
  'gamesPacman',
  'gamesPacmanDesc',
  'gamesPacmanControls',
  'gamesLives',
  'gamesDpad',
  'gamesDpadUp',
  'gamesDpadDown',
  'gamesDpadLeft',
  'gamesDpadRight',
  'gamesKeymap',
  'gamesKeymapWasd',
  'gamesKeymapIjkl',
  'gamesKeymapNumpad',
  'gamesFps'
]);

function createNoteTagTranslations(
  notesFilterAll,
  notesAddTag,
  notesTagPlaceholder,
  notesRemoveTag,
  notesDragToReorder
) {
  return {
    notesFilterAll,
    notesAddTag,
    notesTagPlaceholder,
    notesRemoveTag,
    notesDragToReorder
  };
}

function createGamesTranslations(values) {
  return Object.fromEntries(
    GAMES_TRANSLATION_KEYS.map((key, index) => [key, values[index]])
  );
}

const translations = {
  en: {
    // General UI
    searchPlaceholder: 'Search or enter website',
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
    searchProviderSaveError: 'Failed to save search provider changes. Your last action was not saved.',
    searchProviderNameAriaLabel: 'Provider name',
    searchProviderUrlAriaLabel: 'Search URL template',
    searchProviderSuggestionsUrlPlaceholder: 'https://example.com/suggest?q={query}',
    searchProviderSuggestionsUrlAriaLabel: 'Suggestions URL template',
    searchProviderInvalidSuggestionsUrl: 'Enter a valid suggestions URL with {query} and http(s).',
    searchProviderUnavailable: 'Provider API unavailable.',
    recentSearches: 'Recent searches',
    clearSearchHistory: 'Clear history',
    enableSearchHistory: 'Enable search history',
    searchSuggestionsAriaLabel: 'Search suggestions',
    newApp: 'New',
    feedback: 'Feedback',
    settings: 'Settings',
    simpleMode: 'Simple',
    focusMode: 'Focus',
    todoList: 'Todo List',
      todoApp: 'Todo',
    addTodoPlaceholder: 'Add a new todo...',
    dueDate: 'Due Date',
    dueTime: 'Due Time',
    todoSetDate: 'Set date',
    dueDateUpdatedTo: 'Due date updated to {date}',
    dueDateCleared: 'Due date cleared',
    todoEditRecurrence: 'Repeat',
    recurrenceNone: 'None',
    recurrenceDaily: 'Daily',
    recurrenceWeekly: 'Weekly',
    recurrenceMonthly: 'Monthly',
    todoEditTooltip: 'Edit Todo',
    todoEditTitle: 'Edit Todo',
    todoEditText: 'Text',
    todoEditDetails: 'Details',
    todoDetailsToggle: 'Details',
    todoEditPriority: 'Priority',
    todoSubtasks: 'Subtasks',
    todoAddSubtask: 'Add subtask...',
    todoSubtaskDelete: 'Delete subtask',
    todoSubtaskToggleAria: 'Toggle subtask: {text}',
    todoSubtaskAria: 'Subtask: {text}',
    todoSubtaskUntitled: 'Untitled',
    todoDeleteTooltip: 'Delete Todo',
    todoSaveError: 'Failed to save todo changes. Your last action was not saved.',
    // Delete undo toast (issue #1135)
    todoDeletedUndo: 'Todo deleted.',
    todosDeletedUndo: '{count} todos deleted.',
    todoUndo: 'Undo',
    todoInlinePrevMonth: 'Previous month',
    todoInlineNextMonth: 'Next month',
    todoDueCount: '{count} task due',
    todoDueCountPlural: '{count} tasks due',
    addTodo: 'Add Todo',
    noTodos: 'No todos yet. Add one above!',
    noTodosHint: 'Try adding due dates for better organization.',
    notesTitle: 'Notes',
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
    notesRelatedTitle: 'Related',
    notesDuplicateHint: 'Possible duplicate of',
    notesDuplicateDismiss: 'Dismiss',
    notesSemanticStarting: 'Starting download…',
    notesSemanticNotDownloaded: 'Model not downloaded yet. Toggle off and on to download.',
    notesSemanticPermissionDenied: 'Model download needs Hugging Face access, which was not granted.',
    notesPlaceholder: 'Type your note here...',
    notesDeleteTooltip: 'Delete Note',
    notesEditTooltip: 'Edit',
    notesPreviewTooltip: 'Preview',
    notesSaveError: 'Failed to save note. Your changes were not saved.',
    ...createNoteTagTranslations('All', 'Add tag', 'Tag name...', 'Remove tag', 'Drag to reorder'),
    addNoteTooltip: 'Add note',
    newAppTitle: 'New App',
    newAppDescription: 'Enter a website URL to add it to your apps',
    enterUrl: 'Enter website URL',
    cancel: 'Cancel',
    save: 'Save',
    create: 'Create',
    close: 'Close',
    quickAdd: 'Quick Add',
    quickAddDesc: 'Popular apps to get you started',
    editAppTitle: 'Edit App',
    editAppDescription: 'Enter a new URL for this app',
    renameAppTitle: 'Rename App',
    renameAppDescription: 'Enter a new name for this app',
    enterAppName: 'App name',
    changeThumbnailTitle: 'Change Thumbnail',
    changeThumbnailDescription: 'Enter an image URL for the app icon',
    enterIconUrl: 'https://example.com/icon.png',
    uploadImage: 'Upload image',
    thumbnailImageTooLarge: 'This image is too large. Please choose an image smaller than 1 MB.',
    deleteAppTitle: 'Delete App?',
    deleteAppMessage: 'This app will be permanently removed from your list.',
    delete: 'Delete',
    customBackgroundDeleteConfirmTitle: 'Delete Background',
    customBackgroundDeleteConfirmMessage: 'This custom background will be permanently removed.',

    // URL Validation messages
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
    appAlreadyAdded: 'Already added',

    refreshMotto: 'Refresh motto',
    copyMotto: 'Copy motto',
    copyMottoCopied: 'Copied',
    copyMottoFailed: 'Failed to copy',
    copyFailed: 'Failed to copy text. Please select and copy manually.',
    copySuccess: 'Copied!',
    copyFailedShort: 'Failed',
    editApp: 'Edit',
    renameApp: 'Rename',
    changeThumbnail: 'Change Thumbnail',
    deleteApp: 'Delete',
    createFolder: 'Create Folder',
    renameFolder: 'Rename Folder',
    deleteFolder: 'Delete Folder',
    moveToFolder: 'Move to Folder',
    removeFromFolder: 'Remove from Folder',
    sortAlphabetically: 'Sort Alphabetically',
    hideDefaultApp: 'Hide from Grid',
    renameFolderPrompt: 'Enter new folder name:',
    createFolderPrompt: 'Enter folder name:',
    newFolder: 'New Folder',
    deleteFolderConfirm: 'Delete folder "{name}"? Apps inside will be moved back to the grid.',
    noFoldersCreate: 'No folders yet. Create one now?',
    folderEmpty: 'This folder is empty',

    // Settings
    general: 'General',
    background: 'Background',
    apps: 'Apps',
    clock: 'Clock',
    date: 'Date',
    themes: 'Themes',
    language: 'Language',
    about: 'About',

    // General settings
    generalSettings: 'General',
    generalSettingsDesc: 'Configure basic app behavior',
    openNewTab: 'Open apps in a new tab',
    enableTodoList: 'Enable todo list',
    enableReminders: 'Enable reminders',
    reminderLeadTime: 'Remind before due',
    reminderLeadTimeAtDue: 'At due time',
    reminderLeadTime5min: '5 minutes before',
    reminderLeadTime15min: '15 minutes before',
    reminderLeadTime30min: '30 minutes before',
    reminderLeadTime1hour: '1 hour before',
    reminderLeadTime1day: '1 day before',
    enableNotes: 'Enable notes scratchpad',
    enableMotto: 'Enable daily motto',
    enableSearchBox: 'Show search box',
    enableFocusMode: 'Enable focus mode',
    focusModeExit: 'Exit Focus Mode',

    // Pomodoro settings
    enablePomodoro: 'Enable Pomodoro focus timer',
    pomodoroDurations: 'Focus Timer Durations',
    pomodoroDurationsDesc: 'Configure work and break durations (in minutes)',
    pomodoroWork: 'Work',
    pomodoroShortBreak: 'Short Break',
    pomodoroLongBreak: 'Long Break',
    pomodoroSessionsBeforeLong: 'Sessions before long break',

    // Background settings
    backgroundSettings: 'Background',
    backgroundSettingsDesc: 'Choose your background image',
    interactiveBackground: 'Interactive Background',
    interactiveBackgroundSettingsDesc: 'Choose a subtle pointer-reactive background',
    liveBackground: 'Live Background',
    liveBackgroundSettings: 'Live Background',
    liveBackgroundSettingsDesc: 'Choose an animated background video',
    playbackControls: 'Playback',
    uploadBackground: 'Upload Background',
    uploadLiveBackground: 'Upload Live Background',
    videoAutoplay: 'Autoplay live background',
    videoAutoplayDesc: 'Automatically play video backgrounds when selected',
    videoMuted: 'Mute live background',
    videoMutedDesc: 'Keep video backgrounds silent by default',
    videoPauseHidden: 'Pause when tab is hidden',
    videoPauseHiddenDesc: 'Save resources by pausing video when you switch tabs',

    // Background readability overlay
    bgOverlay: 'Readability',
    bgOverlayDesc: 'Dim, blur, or tint the background so text stays readable',
    bgOverlayDim: 'Dim',
    bgOverlayBlur: 'Blur',
    bgOverlayTint: 'Tint',
    bgOverlayTintStrength: 'Tint strength',
    bgOverlayReset: 'Reset overlay',

    // Background Rotation settings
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
    bgRotationTod: 'Time of day',
    bgRotationDayTime: 'Day starts at',
    bgRotationNightTime: 'Night starts at',
    bgRotationDayPicker: 'Day backgrounds',
    bgRotationNightPicker: 'Night backgrounds',
    bgRotationPicker: 'Select backgrounds to rotate',
    bgRotationUploads: 'Your uploads',
    bgRotationNext: 'Next Background',
    bgRotationSaveError: 'Failed to save background rotation settings. Your last action was not saved.',
    rotationOptions: 'Options',

    // Apps settings
    appsSettings: 'Apps',
    appGridSaveError: 'Failed to save app changes. Your last action was not saved.',
    gameStatsSaveError: 'Failed to save game statistics. Your latest score was not saved.',
    gameStatsLoadError: 'Game statistics could not be read.',
    gameSavesLoadError: 'Saved game progress could not be read.',
    gameSavesSaveError: 'Failed to save game progress. Your latest run was not saved.',
    appsSettingsDesc: 'Customize app icons',
    iconStyle: 'Icon Style',
    iconStyleDesc: 'Choose the shape and appearance of your app icons',
    minimal: 'Minimal',
    square: 'Square',
    rounded: 'Rounded',
    circle: 'Circle',
    iconSize: 'Icon Size',
    iconSizeDesc: 'Adjust the size of your app icons',
    resetSize: 'Reset Size',
    visibleApps: 'Built-in Apps',
    visibleAppsDesc: 'Choose which built-in apps appear in the grid',

    // Clock settings
    clockSettings: 'Clock Style',
    clockSettingsDesc: 'Customize the appearance of your clock display',
    clockFormat: 'Time Format',
    clockFormatAuto: 'Locale Default',
    clockFormat12Hour: '12-Hour',
    clockFormat24Hour: '24-Hour',
    color: 'Color',
    font: 'Font',
    size: 'Size',
    resetStyle: 'Reset Style',

    // Date settings
    dateSettings: 'Date Style',
    dateSettingsDesc: 'Customize the appearance of your date display',
    dateFormat: 'Date Format',
    dateFormatAuto: 'Locale Default',
    dateFormatLong: 'Long',
    dateFormatCompact: 'Compact',
    dateFormatNumeric: 'Numeric',
    timezones: 'Time Zones',
    timezonesDesc: 'Add up to 5 additional time zone clocks below your main clock',
    selectTimezone: 'Select a time zone...',
    addTimezone: 'Add',
    removeTimezone: 'Remove',
    removeTimezoneLabel: 'Remove {city} time zone',
    timezoneMoreResults: '{shown} of {total} time zones',

    // Weather settings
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
    weatherHourly: 'Hourly Forecast',
    weatherNow: 'Now',
    weatherHigh: 'High',
    weatherLow: 'Low',

    // Themes settings
    themeSettings: 'Theme',
    themeSettingsDesc: 'Choose your preferred interface theme',
    dark: 'Dark',
    light: 'Light',
    system: 'System',
    autoTheme: 'Auto Theme',
    autoThemeDesc: 'Switch theme automatically by time of day',
    autoThemeToggle: 'Enable auto theme scheduling',
    autoThemeLightAt: 'Light theme at',
    autoThemeDarkAt: 'Dark theme at',

    // Language settings
    languageSettings: 'Language',
    languageSettingsDesc: 'Choose your preferred language',
    english: 'English',
    chinese: '中文',
    japanese: 'Japanese',
    korean: 'Korean',
    spanish: 'Spanish',
    french: 'French',
    german: 'German',
    portuguese: 'Portuguese',
    russian: 'Russian',

    // About settings
    aboutSettings: 'About New-Tab',
    aboutSettingsDesc: 'Customize your new tab experience with beautiful backgrounds, apps, and settings',
    project: 'Project',
    version: 'Version',
    createdBy: 'Created by',
    openSource: 'Open source project',
    onboardingTour: 'Onboarding Tour',
    restartTour: 'Restart Tour',
    tourDesc: 'Review the key features and customization options',
    startTour: 'Start Tour',
    repository: 'Repository',
    viewSource: 'View source code & contribute',
    updates: 'Updates',
    enableUpdates: 'Enable automatic update checks',
    updateStatus: 'Update checker not loaded',
    updateCheckerNotLoaded: 'Update checker not loaded',
    checkNow: 'Check for Updates Now',
    updateDesc: 'Checks for new versions from GitHub releases once per day when enabled.',
    versionLabel: 'Version',
    updateChecksDisabled: 'Update checks disabled',
    updateChecksBrowserOnly: 'Version checks are only available when the extension is loaded in the browser.',
    updateChecksUnavailableOutsideRuntime: 'Update checks are unavailable outside the extension runtime.',
    updateCheckFailed: 'Failed to check for updates. Please try again later.',
    updateCheckUnsupportedVersion: 'Unable to compare version strings because the update metadata uses an unsupported format.',
    updateNotificationBody: 'New-Tab v{version} is now available.',
    updateNotificationViewRelease: 'View Release',
    releaseNotesTitle: 'What\'s New',
    releaseNotesBody: 'New-Tab has been updated to v{version}. Here are the highlights:',
    releaseNotes056AppShortcuts: 'App grid: assign a keyboard shortcut to any app and launch it with that key combo',
    releaseNotes056EditAppUrl: 'App grid: edit a custom app\'s URL in place instead of removing and re-adding it',
    releaseNotes056TodoSearchToday: 'Todo list: filter tasks by keyword and switch to a Today view for tasks due today',
    releaseNotes056AiMultiline: 'AI chat: write multi-line prompts before sending',
    releaseNotes056GamesControls: 'Games: gamepad support, drag steering, configurable keymaps, and an optional FPS counter in Snake and Pac-Man',
    releaseNotes056BackupFixes: 'Settings backups now keep game progress and todo sort order, and importing re-applies background rotation',
    releaseNotes056WhatsNewRecap: 'A What\'s New recap is now available from Settings and About',
    releaseNotes057AppIconUpload: 'App icons: upload your own image file for any app',
    releaseNotes057TodoUndo: 'Todo list: undo deleting a task right after removing it',
    releaseNotes057StandaloneTodo: 'The standalone Todo app is available again',
    releaseNotes057EnglishMottos: 'Daily mottos are shown in English for languages without translated mottos',
    releaseNotes057SettingsFixes: 'Fixes: Pomodoro settings and todo focus stats now save reliably',
    releaseNotes057Accessibility: 'Icon-only buttons now have screen reader labels',
    releaseNotes058LiquidGlass: 'Liquid Glass: modals, panels, and hero widgets get a refractive glass look (toggle in Settings)',
    releaseNotes058Pomodoro: 'Pomodoro: a standalone focus session that does not need a todo',
    releaseNotes058TodoDates: 'Todo: type due dates in plain language and they are parsed automatically',
    releaseNotes058TodoFilters: 'Todo: new Upcoming and Medium priority filters',
    releaseNotes058Weather: 'Weather: today\'s high and low temperatures are shown',
    releaseNotes058TimezoneClocks: 'Timezone clocks: add any IANA time zone, not just preset cities',
    releaseNotes058NotesExport: 'Notes: dedicated export and import controls',
    releaseNotes058TodoStats: 'Todo Stats: summary metrics and CSV export',
    releaseNotes059SemanticNotesSearch: 'Notes: search your notes by meaning, on-device',
    releaseNotes059HideSearchToggle: 'Settings: hide the search box with a new toggle',
    releaseNotes059LightThemeTodo: 'Todo: text is easier to read in the light theme',
    releaseNotes059SettingsContrast: 'Settings: improved text contrast in the Settings modal',
    releaseNotes059MonthlyTodos: 'Todo: monthly recurring todos stay on their day after short months',
    releaseNotes059AiTruncatedAnswers: 'AI: a reply cut off by a dropped connection is no longer saved as complete',
    releaseNotes065AppUrlSchemes: 'Security: custom app URLs with unsafe schemes such as javascript: are rejected',
    releaseNotes065TodoDueDate: 'Todo: due dates are found correctly for todos whose IDs contain special characters',
    releaseNotes065GameTouchRestart: '2048: after game over, only a deliberate tap restarts the game',
    releaseNotes065TodoUndoRetry: 'Todo: undo can be retried after a restore fails to save',
    releaseNotes065IconCacheStale: 'App icons: cached icons with future timestamps are refreshed instead of kept forever',
    releaseNotes065ProviderIds: 'Search: custom providers with ids like "constructor" no longer clash with built-in names',
    releaseNotes064ImportDuplicateIds: 'Data: imports with duplicate todo or note IDs are rejected instead of corrupting your lists',
    releaseNotes064TodoFreshState: 'Todo: marking a todo done uses its latest state, so changes from another window are kept',
    releaseNotes064NoteEmptySave: 'Notes: a pending note edit no longer saves empty text over your note',
    releaseNotes064SearchDotsSpaces: 'Search: queries containing dots or extra spaces are handled correctly',
    releaseNotes064UrlValidation: 'Security: app and provider URLs with hidden tab or line-break characters are rejected',
    releaseNotes064CustomBackgroundDb: 'Backgrounds: custom background storage reconnects when its database connection is interrupted',
    releaseNotes063ReminderMarkDone: 'Reminders: "Mark done" on a todo reminder now counts the completion toward your stats',
    releaseNotes063RecentSearchesGlass: 'Liquid glass: the recent searches panel now uses the liquid glass style',
    releaseNotes063AddAppGlyph: 'Liquid glass: the Add app icon renders white in both themes',
    releaseNotes063FaviconQuality: 'App icons: website icons are resampled to a smooth 128px image before caching',
    releaseNotes063PomodoroElapsed: 'Pomodoro: changing a phase duration keeps your elapsed time',
    releaseNotes063StartupLoad: 'Startup: less-used features load on first use for a faster first paint',
    releaseNotes062ReminderCompleted: 'Reminders: queued reminders no longer fire for todos you already completed',
    releaseNotes062ImeEnter: 'Input: pressing Enter while composing text with an IME no longer submits early',
    releaseNotes062IconTimeout: 'App icons: icon downloads that hang now time out instead of waiting forever',
    releaseNotes062CacheTimestamps: 'Weather cache: entries with future timestamps are refreshed instead of being kept indefinitely',
    releaseNotes061LiquidGlassSearch: 'Liquid glass: the search bar now uses the liquid glass style',
    releaseNotes061AppIconsWhite: 'Liquid glass: built-in app icons appear white in both themes',
    releaseNotes061MarkdownLinks: 'AI: links and image titles in answers now render correctly',
    releaseNotes061ProviderQuery: 'Search: provider search links fill in your query everywhere',
    releaseNotes061TimezoneOffsets: 'Time zones: the picker shows UTC offsets as hours and minutes',
    releaseNotes061CorruptDataBackup: 'Data: a corrupt store for notes, todos, or game saves is backed up instead of overwritten',
    releaseNotes060SyncDeletes: 'Sync: items deleted in one window no longer come back from another',
    releaseNotes060BackgroundSync: 'Backgrounds: custom background changes sync across open new-tab windows',
    releaseNotes060EyeCareSleep: 'Eye-care reminder: sleep and wall-clock gaps no longer count as active time',
    releaseNotes060TodoDaylightSaving: 'Todo: reminders are never scheduled for a time skipped by daylight saving',
    releaseNotes060ImportStreak: 'Data: merging stats keeps your higher longest streak',
    releaseNotes060WeatherTimeout: 'Weather: requests time out instead of leaving the widget stuck loading',
    releaseNotes055SystemTheme: 'Added a System theme that follows your device\'s light or dark mode',
    releaseNotes055TodoSortOrder: 'The Todo list now has selectable sort orders: manual, due date, priority, created, and A-Z',
    releaseNotes055BuiltInAppsFolders: 'Built-in apps can now be moved into folders',
    releaseNotes055AiRenameRegenerate: 'AI chat: rename conversations and regenerate the last answer',
    releaseNotes055GamesControls: 'Games: Snake and Pac-Man miss fewer inputs, with swipe steering and an on-screen D-pad',
    releaseNotes055CustomSearchSuggestions: 'Custom search providers can now show autocomplete suggestions from their configured suggestions endpoint',
    releaseNotes055BackupMedia: 'Settings backups now carry uploaded background media up to the size limit and keep the web-grounding setting intact',
    releaseNotes055SmoothBackgrounds: 'Smoother animated backgrounds and lighter transitions',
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
    viewFullChangelog: 'View Full Changelog',
    whatsNew: 'What\'s New',
    updateManualNewVersion: 'New version v{version} is available!',
    updateManualDevelopmentVersion: 'You\'re running a development version (v{currentVersion}). Latest release is v{latestVersion}.',
    updateManualLatestVersion: 'You\'re running the latest version!',
    dismiss: 'Dismiss',
    neverChecked: 'Never checked for updates',
    lastCheckedLessThanHour: 'Last checked: less than an hour ago',
    lastCheckedHoursAgo: 'Last checked: {n} hour ago',
    lastCheckedHoursAgoPlural: 'Last checked: {n} hours ago',
    lastCheckedDaysAgo: 'Last checked: {n} day ago',
    lastCheckedDaysAgoPlural: 'Last checked: {n} days ago',
    checking: 'Checking...',

    // Calendar
    clear: 'Clear',
    today: 'Today',

    // Days of week
    sunday: 'Su',
    monday: 'Mo',
    tuesday: 'Tu',
    wednesday: 'We',
    thursday: 'Th',
    friday: 'Fr',
    saturday: 'Sa',

    // Months (for calendar)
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

    // Todo date picker
    clearDate: 'Clear',
    todayDate: 'Today',
    
    // Todo filters
    filterAll: 'All',
    filterPending: 'Pending',
    filterCompleted: 'Completed',
    filterOverdue: 'Overdue',
    filterToday: 'Today',
    filterUpcoming: 'Upcoming',
    priorityHigh: 'High',
    priorityMedium: 'Medium',
    priorityLow: 'Low',
    priorityHighTitle: 'High Priority',
    priorityMediumTitle: 'Medium Priority',
    priorityLowTitle: 'Low Priority',
    // Todo sort selector (issue #1013)
    todoSortLabel: 'Sort',
    todoSortManual: 'Manual',
    todoSortDue: 'Due date',
    todoSortPriority: 'Priority',
    todoSortCreated: 'Created',
    todoSortAz: 'A-Z',
    // Todo toolbar text search (issue #1060)
    todoSearchPlaceholder: 'Search todos...',
    clearCompletedText: 'Clear Completed',
    clearCompletedConfirmTitle: 'Clear Completed Todos?',
    clearCompletedConfirmMessage: 'This will remove all completed todos. You can undo this for a few seconds after clearing.',
    clearCompletedConfirmButton: 'Clear Completed',
    emptyStateTitle: 'No todos yet. Add one above!',
    emptyStateDesc: 'Try adding due dates for better organization.',
    todoNoResults: 'No matching todos.',

    // Todo bulk selection toolbar (issue #942)
    bulkActionsLabel: 'Bulk todo actions',
    bulkComplete: 'Mark complete',
    bulkDelete: 'Delete',
    selectedCount: '{count} selected',
    todoSelectAria: 'Select todo: {text}',
    exportTodos: 'Export',
    importTodos: 'Import',
    importConfirmTitle: 'Import Todos',
    importConfirmMessage: 'How would you like to import? Merge adds new todos while keeping existing ones. Replace clears all current todos and imports the new list.',
    importMerge: 'Merge',
    importReplace: 'Replace',
    importInvalidData: 'Invalid todo data. Please select a valid JSON file.',
    importReadError: 'Failed to read the selected file.',
    importSuccess: 'Imported {count} todos successfully.',
    importNoNewTodos: 'No new todos to import.',
    exportNotes: 'Export',
    importNotes: 'Import',
    notesImportSuccess: 'Imported {count} notes successfully.',
    notesImportNoNew: 'No new notes to import.',
    notesImportInvalid: 'Invalid notes data. Please select a valid JSON file.',

    // Data Manager
    data: 'Data',
    dataBackupTitle: 'Backup & Restore',
    dataBackupDesc: 'Export your settings or import from a backup file',
    exportData: 'Export Data',
    exportDataDesc: 'Download a JSON file with all your settings, todos, notes, and apps',
    exportDataBtn: 'Export Data',
    dataExportSuccess: 'Data exported successfully.',
    dataExportReadError: 'Export failed: could not read all settings.',
    importData: 'Import Data',
    importDataDesc: 'Restore settings from a previously exported backup file',
    importDataBtn: 'Import Data',
    dataImportConfirmTitle: 'Import Data',
    dataImportConfirmMessage: 'How would you like to import? Merge adds new items while keeping existing ones. Replace clears all current data and imports from the backup.',
    dataImportInvalidFile: 'Invalid file format.',
    dataImportInvalidStructure: 'Missing data section.',
    dataImportInvalidKeys: 'Disallowed keys found.',
    dataImportInvalidShape: 'Invalid value for key.',
    dataImportUnsupportedVersion: 'Unsupported backup version.',
    dataImportReadError: 'Failed to read the selected file.',
    dataImportParseError: 'Invalid JSON file.',
    dataImportMergeSuccess: 'Merged {count} settings successfully.',
    dataImportReplaceSuccess: 'Replaced all settings with imported data.',
    dataImportPartialSuccess: 'Import completed with some errors. Some old data could not be removed.',
    dataImportLateWriteFailure: 'Some imported data failed to save after the import finished.',
    dataExportMediaSkipped: 'Backup created, but some custom background media could not be included.',
    dataImportInvalidCustomBackgrounds: 'The backup contains invalid custom background data.',
    dataImportInvalidMedia: 'A custom background in this backup has invalid media data.',
    dataImportMediaTooLarge: 'A custom background in this backup exceeds the size limit.',
    dataLimitations: 'Limitations',
    dataLimitationsDesc: 'Custom background images/videos are included in backups up to the size limit; oversized media is skipped.',

    // Onboarding
    onboardingLanguageTitle: 'Choose Your Language 🌐',
    onboardingLanguageContent: 'Select your preferred language for the interface. You can change this later in Settings.',
    onboardingThemeTitle: 'Choose Your Theme 🌙',
    onboardingThemeContent: 'Select your preferred interface theme. You can switch between dark and light modes anytime in Settings.',
    onboardingWelcomeTitle: 'Welcome to New-Tab! 🎉',
    onboardingWelcomeContent: 'Let\'s take a quick tour of the features to help you get started with personalizing your new tab page.',
    onboardingClockTitle: 'Clock & Date Display',
    onboardingClockContent: 'Your current time and date are displayed here. You can customize the appearance in Settings.',
    onboardingSearchTitle: 'Web Search',
    onboardingSearchContent: 'Search the web from your new tab using your browser\'s default search provider.',
    onboardingAppsTitle: 'App Shortcuts',
    onboardingAppsContent: 'Add your favorite websites as quick-launch icons. Drag and drop to reorder them.',
    onboardingBackgroundTitle: 'Beautiful Backgrounds',
    onboardingBackgroundContent: 'Choose from stunning built-in backgrounds or upload your own. Access this in Settings > Background.',
    onboardingMottoTitle: 'Daily Inspiration',
    onboardingMottoContent: 'Enjoy a new motivational quote each day. Click the refresh button to get a random quote or the copy button to copy it.',
    onboardingSettingsTitle: 'Customization Center',
    onboardingSettingsContent: 'Click the gear icon to access extensive customization options for themes, styling, and more.',
    onboardingCompleteTitle: 'You\'re All Set! ✨',
    onboardingCompleteContent: 'You now know the basics of New-Tab. Explore the settings to make it truly yours. You can always restart this tour from Settings > About.',
    onboardingSaveError: 'Failed to save onboarding completion. Your progress was kept so you can retry.',

    // Onboarding navigation
    previous: 'Previous',
    next: 'Next',
    finish: 'Finish',

    // Keyboard shortcuts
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
    shortcutSaveError: 'Failed to save shortcut changes. Your last action was not saved.',
    featureToggleSaveError: 'Failed to save this setting. Your last action was not saved.',

    // Shortcuts settings tab
    shortcuts: 'Shortcuts',
    keyboardShortcuts: 'Keyboard Shortcuts',
    keyboardShortcutsDesc: 'Customize keyboard shortcuts for quick actions',
    resetToDefaults: 'Reset to Defaults',
    resetShortcuts: 'Reset Shortcuts',

    // AI Assistant
    ai: 'AI Assistant',
    aiAssistant: 'AI Assistant',
    aiWelcome: 'Welcome to AI Assistant',
    aiWelcomeSubtitle: 'Ask me anything!',
    aiPlaceholder: 'Type your message...',
    aiError: 'An error occurred. Please try again.',
    aiRateLimit: 'Too many requests. Please wait.',
    aiRateLimitRetryAfter: 'Rate limited. Try again in {seconds} seconds',
    aiRequestInProgress: 'A request is already in progress. Please wait for it to complete.',
    aiClearConfirm: 'Clear chat history?',
    aiAPIKeyMissing: 'API key not configured',
    aiSearchEnabled: 'Enable AI search',
    aiSearchConversations: 'Search...',
    aiDeleteConfirmTitle: 'Delete Conversation?',
    aiDeleteConfirmMessage: 'This action cannot be undone. The entire conversation will be permanently removed.',
    aiCancel: 'Cancel',
    aiDelete: 'Delete',
    aiNewChat: 'New Chat',
    aiConversations: 'Conversations',
    aiNoConversations: 'No conversations yet',
    aiNoSearchResults: 'No matching conversations',
    aiNewConversation: 'New Conversation',
    aiDeleteConversation: 'Ctrl+Click to delete without confirmation',
    aiDeleteConfirm: 'Delete this conversation?',
    aiJustNow: 'Just now',
    aiOnline: 'Online',
    aiOffline: 'Offline',
    aiThinking: 'Thinking...',
    aiAuthError: 'Invalid or missing API key',
    aiForbidden: 'Access forbidden',
    aiServerError: 'Service error. Please try again later.',
    aiNetworkError: 'Network error occurred',
    aiInvalidResponse: 'Invalid response format',
    aiNoContent: 'No content in response',
    aiMessageRequired: 'Message is required',
    aiMessageEmpty: 'Message cannot be empty',
    aiMessageTooLong: 'Message too long (max 2000 characters)',
    aiMessageInvalidChars: 'Message contains invalid control characters',
    aiSend: 'Send',
    aiStopStreaming: 'Stop',
    aiRegenerate: 'Regenerate',
    aiScrollToBottom: 'Scroll to bottom',
    aiSaveError: 'Failed to save conversations. Your last action was not saved.',
    aiStorageFullError: 'Storage is full. Export or delete old conversations to free space.',
    aiConversationLoadError: 'Some saved conversations could not be loaded. A backup copy of the rejected data was kept.',

    // Bootstrap error overlay
    bootstrapErrorTitle: 'Extension failed to load',
    bootstrapErrorDesc: 'The following module(s) could not be loaded:',
    bootstrapErrorHint: 'If the problem persists, reinstall the extension.',
    bootstrapErrorReload: 'Reload',

    // Eye-care reminder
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

    // Todo stats
    enableTodoStats: 'Enable daily stats',
    statsTitle: 'Stats',
    clearStats: 'Clear Stats',
    completedToday: 'Completed Today',
    completedThisWeek: 'This Week',
    currentStreak: 'Current Streak',
    longestStreak: 'Longest Streak',
    last30Days: 'Last 30 Days',
    statsToggle: 'Stats',
    statsToggleAriaLabel: 'Toggle statistics panel',
    heatmapCellTitle: '$1$: $2$ completed',
    todoStatsTotal: '30-Day Total',
    todoStatsTrend: 'Trend vs Yesterday',
    todoStatsBestDay: 'Best Day',
    todoStatsRollingAvg: '7-Day Avg (completions/day)',
    todoStatsExport: 'Export CSV',
    todoStatsExportSuccess: 'Todo stats download started.',

    // Pomodoro stats
    enablePomodoroStats: 'Enable focus stats',
    pomodoroStatsTitle: 'Focus Stats',
    pomodoroSessionsToday: 'Sessions Today',
    pomodoroSessionsThisWeek: 'Sessions This Week',
    pomodoroMinutesToday: 'Minutes Today',
    pomodoroMinutesThisWeek: 'Minutes This Week',
    pomodoroHeatmapCellTitle: '$1$: $2$ sessions',
    pomodoroStatsToggle: 'Focus stats',
    pomodoroStatsToggleAriaLabel: 'Toggle focus statistics panel',
    pomodoroStatsTotal: '30-Day Total',
    pomodoroStatsTrend: 'Trend vs Yesterday',
    pomodoroStatsBestDay: 'Best Day',
    pomodoroStatsRollingAvg: '7-Day Avg (sessions/day)',
    pomodoroStatsByTodo: 'Minutes by Task This Week',
    pomodoroStatsExport: 'Export CSV',
    pomodoroStatsExportSuccess: 'Focus stats exported.',
    pomodoroStatsSaveError: 'Failed to save focus stats. Your last action was not saved.',


    // Web grounding
    aiGroundWithWeb: 'Ground with web',
    aiGroundWithWebDescription: 'Use live web results for current answers.',
    aiSources: 'Sources',
    aiIncludeNotes: 'Include my notes',
    aiIncludeNotesDescription: 'Add the most relevant local notes to the prompt. They are sent to the AI model with your message.',
    aiContextNotesUsed: 'Notes used as context',
    aiSearchingWeb: 'Searching the web…',
    aiGroundingFallback: 'Web search is unavailable. Answering without live web data.',
    // Games
    ...createGamesTranslations(['Games', 'Enable games', 'Play', 'Continue', 'Saved', 'Back', 'Score', 'High Score', 'Best Moves', 'Moves', 'Time', 'Game Over', 'You Win!', 'Paused', 'Press Space to restart', 'Press Space or tap to restart', 'No games available', 'Games are disabled. Enable them in Settings.', 'Snake', 'Classic snake game. Eat food to grow!', 'Arrow keys or WASD to move, Space to pause', '2048', 'Merge tiles to reach 2048!', 'Arrow keys or WASD to merge tiles', 'Memory Match', 'Find matching pairs of cards!', 'Flip cards to find matching pairs'])
  }
};

const customBackgroundErrorTranslations = {
  en: ['Failed to load custom backgrounds. Please try again.', 'Failed to load the custom background. Please try again.', 'Failed to delete the custom background. Please try again.', 'Failed to open the delete confirmation dialog. Please try again.', 'Please select a video file.', 'Please select an image file.', 'Failed to process the file. Please try a different file.']
};

// Merge passes are applied per locale instead of once for every locale: en
// runs them at evaluation time below, and a lazily loaded locale runs them
// from registerLocale() so its table ends up exactly as complete as en.
function applyCustomBackgroundErrorMerges(code) {
  const target = translations[code];
  const messages = customBackgroundErrorTranslations[code];
  if (!target || !messages) return;
  target.customBackgroundsLoadError = messages[0];
  target.customBackgroundLoadError = messages[1];
  target.customBackgroundDeleteError = messages[2];
  target.customBackgroundDialogError = messages[3];
  target.customBgSelectVideo = messages[4];
  target.customBgSelectImage = messages[5];
  target.customBgProcessError = messages[6];
}

// The AI export strings are defined here rather than inline in each per-locale
// block. Those blocks are structurally identical across locales, so repeating
// the same five keys in every one would count as new duplication in
// SonarCloud's quality gate (same reason the gamesLevel map exists below).
const aiExportTranslations = {
  en: ['Export conversation as Markdown', 'Export All', 'Conversation exported.', 'Conversations exported.', 'Failed to export the conversation.']
};

function applyAiExportMerges(code) {
  const target = translations[code];
  const messages = aiExportTranslations[code];
  if (!target || !messages) return;
  target.aiExportConversation = messages[0];
  target.aiExportAll = messages[1];
  target.aiExportSuccess = messages[2];
  target.aiExportAllSuccess = messages[3];
  target.aiExportError = messages[4];
}

// Single-string AI key kept in a per-language map (same shape as
// gamesLevelTranslations) so the rename affordance's label does not repeat a
// new line in every per-locale table. Every supported language needs an entry
// here or the key would leak as the raw key name in that locale.
const aiRenameTranslations = {
  en: 'Rename conversation'
};

function applyAiRenameMerges(code) {
  const target = translations[code];
  const value = aiRenameTranslations[code];
  if (!target || !value) return;
  target.aiRenameConversation = value;
}

// The games "Level" label is defined here rather than in the per-locale
// createGamesTranslations arrays. Those blocks are structurally identical across
// locales, so appending a string to each one would count every line as new
// duplication in SonarCloud's quality gate. Because it is no longer part of the
// positional arrays, the 'gamesLevel' key must stay out of GAMES_TRANSLATION_KEYS
// (that list drives createGamesTranslations one-to-one), and this map is the
// single source of truth for the key: every locale in SUPPORTED_LANGUAGES must
// have an entry here, or gamesLevel will be undefined for it.
const gamesLevelTranslations = {
  en: 'Level'
};

function applyGamesLevelMerges(code) {
  const target = translations[code];
  if (!target || !gamesLevelTranslations[code]) return;
  target.gamesLevel = gamesLevelTranslations[code];
}

// Like gamesLevel, the ready-screen strings live in a per-language map instead
// of the positional createGamesTranslations arrays so they don't add duplicated
// lines to the SonarCloud quality gate. Each supported language must have an
// entry here, or the key resolves to the English fallback in the games.
const gamesReadyTranslations = {
  en: { gamesReady: 'Ready?', gamesReadyStart: 'Press Space or tap to start', gamesStart: 'Start' }
};

// On-screen D-pad labels for touch play (#1019). Same per-language map
// pattern as gamesReadyTranslations so the strings stay out of the positional
// createGamesTranslations arrays. Every locale in SUPPORTED_LANGUAGES needs
// an entry here or the key resolves to the English fallback.
const gamesDpadTranslations = {
  en: { gamesDpad: 'Direction pad', gamesDpadUp: 'Up', gamesDpadDown: 'Down', gamesDpadLeft: 'Left', gamesDpadRight: 'Right' }
};

// Configurable steering-key labels for the Games settings select (#1023).
// Same per-language map pattern as gamesDpadTranslations so the strings stay
// out of the positional createGamesTranslations arrays.
const gamesKeymapTranslations = {
  en: { gamesKeymap: 'Steering keys', gamesKeymapWasd: 'Arrow keys + WASD', gamesKeymapIjkl: 'IJKL', gamesKeymapNumpad: 'Numpad' }
};

// Label for the Games FPS-readout checkbox (#1036). Same per-language map
// pattern as gamesKeymapTranslations so the string stays out of the
// positional createGamesTranslations arrays.
const gamesFpsTranslations = {
  en: { gamesFps: 'Show FPS in games' }
};

// Liquid Glass setting label (#1109).
const liquidGlassTranslations = {
  en: { liquidGlass: 'Liquid Glass' }
};

const flappyBirdTranslations = {
  en: {
    gamesFlappyBird: 'Flappy Bird',
    gamesFlappyBirdDesc: 'Flappy Bird game. Guide the bird through the pipes!',
    gamesFlappyBirdControls: 'Press ↑ / W or tap/click to flap; Space pauses/resumes'
  }
};

const pacmanTranslations = {
  en: {
    gamesPacman: 'Pac-Man',
    gamesPacmanDesc: 'Pac-Man maze game. Eat every dot and dodge the ghosts!',
    gamesPacmanControls: 'Arrow keys or WASD to move, Space to pause',
    gamesLives: 'Lives'
  }
};

const pomodoroTranslations = {
  en: {
    enablePomodoro: 'Enable Pomodoro focus timer', pomodoroDurations: 'Focus Timer Durations', pomodoroDurationsDesc: 'Configure work and break durations (in minutes)', pomodoroWork: 'Work', pomodoroShortBreak: 'Short Break', pomodoroLongBreak: 'Long Break', pomodoroSessionsBeforeLong: 'Sessions before long break', pomodoroPhaseWork: 'Focus', pomodoroPhaseShortBreak: 'Short Break', pomodoroPhaseLongBreak: 'Long Break', pomodoroSessionLabel: 'Session {number}', pomodoroPause: 'Pause', pomodoroResume: 'Resume', pomodoroSkip: 'Skip', pomodoroReset: 'Reset', pomodoroStartFocus: 'Start Focus', pomodoroStopFocus: 'Stop Focus', pomodoroWorkComplete: 'Focus session complete!', pomodoroWorkCompleteBody: 'Task: {task}', pomodoroWorkCompleteNoTaskBody: 'Time for a break.', pomodoroBreakComplete: 'Break over!', pomodoroBreakCompleteBody: 'Ready to focus again?', enablePomodoroStats: 'Enable focus stats', pomodoroStatsTitle: 'Focus Stats', pomodoroSessionsToday: 'Sessions Today', pomodoroSessionsThisWeek: 'This Week', pomodoroMinutesToday: 'Minutes Today', pomodoroMinutesThisWeek: 'Minutes This Week', pomodoroHeatmapCellTitle: '$1$: $2$ sessions', pomodoroStatsToggle: 'Focus stats', pomodoroStatsToggleAriaLabel: 'Toggle focus statistics panel', pomodoroStatsTotal: '30-Day Total', pomodoroStatsTrend: 'Trend vs Yesterday', pomodoroStatsBestDay: 'Best Day', pomodoroStatsRollingAvg: '7-Day Avg (sessions/day)', pomodoroStatsByTodo: 'Minutes by Task This Week', pomodoroStatsExport: 'Export CSV', pomodoroStatsSessionsUnit: 'sessions', pomodoroStatsExportSuccess: 'Focus stats download started.'
  },
  en_US: {
    enablePomodoro: 'Enable Pomodoro focus timer', pomodoroDurations: 'Focus Timer Durations', pomodoroDurationsDesc: 'Configure work and break durations (in minutes)', pomodoroWork: 'Work', pomodoroShortBreak: 'Short Break', pomodoroLongBreak: 'Long Break', pomodoroSessionsBeforeLong: 'Sessions before long break', pomodoroPhaseWork: 'Focus', pomodoroPhaseShortBreak: 'Short Break', pomodoroPhaseLongBreak: 'Long Break', pomodoroSessionLabel: 'Session {number}', pomodoroPause: 'Pause', pomodoroResume: 'Resume', pomodoroSkip: 'Skip', pomodoroReset: 'Reset', pomodoroStartFocus: 'Start Focus', pomodoroStopFocus: 'Stop Focus', pomodoroWorkComplete: 'Focus session complete!', pomodoroWorkCompleteBody: 'Task: {task}', pomodoroWorkCompleteNoTaskBody: 'Time for a break.', pomodoroBreakComplete: 'Break over!', pomodoroBreakCompleteBody: 'Ready to focus again?', enablePomodoroStats: 'Enable focus stats', pomodoroStatsTitle: 'Focus Stats', pomodoroSessionsToday: 'Sessions Today', pomodoroSessionsThisWeek: 'Sessions This Week', pomodoroMinutesToday: 'Minutes Today', pomodoroMinutesThisWeek: 'Minutes This Week', pomodoroHeatmapCellTitle: '$1$: $2$ sessions', pomodoroStatsToggle: 'Focus stats', pomodoroStatsToggleAriaLabel: 'Toggle focus statistics panel', pomodoroStatsTotal: '30-Day Total', pomodoroStatsTrend: 'Trend vs Yesterday', pomodoroStatsBestDay: 'Best Day', pomodoroStatsRollingAvg: '7-Day Avg (sessions/day)', pomodoroStatsByTodo: 'Minutes by Task This Week', pomodoroStatsExport: 'Export CSV', pomodoroStatsSessionsUnit: 'sessions', pomodoroStatsExportSuccess: 'Focus stats download started.'
  }
};

function applyPomodoroMerges(code) {
  Object.keys(pomodoroTranslations).forEach(function (language) {
    if (language !== code && language.split('_')[0] !== code) return;
    const target = translations[language] || translations[language.split('_')[0]];
    if (target) {
      Object.assign(target, pomodoroTranslations[language]);
    }
  });
}

const SUPPORTED_LANGUAGES = [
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

function getSupportedLanguages() {
  return SUPPORTED_LANGUAGES;
}

const ACCESSIBILITY_TRANSLATIONS = {
  en: {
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
    accessibilityTodoListUpdatedOne: 'Todo list updated. {count} item shown.'
  }
};

const WHOLE_TABLE_MERGE_TABLES = [
  gamesReadyTranslations,
  gamesDpadTranslations,
  gamesKeymapTranslations,
  gamesFpsTranslations,
  liquidGlassTranslations,
  flappyBirdTranslations,
  pacmanTranslations,
  ACCESSIBILITY_TRANSLATIONS
];

function applyWholeTableMerges(code) {
  const target = translations[code];
  if (!target) return;
  WHOLE_TABLE_MERGE_TABLES.forEach(function (table) {
    const values = table[code];
    if (!values) return;
    Object.assign(target, values);
  });
}

// Runs every feature-string merge pass for a single locale. en runs it at
// evaluation time; registerLocale() runs it again for a locale whose table
// arrives from src/core/locales/<code>.js so lazily loaded locales get the
// same games/Pomodoro/accessibility/AI-export keys as the inline en table.
// (The What's New bullets are not merged here — each locale file carries its
// release-notes keys directly, next to its 0.5.4 bullets.)
function applyLocaleMerges(code) {
  applyCustomBackgroundErrorMerges(code);
  applyAiExportMerges(code);
  applyAiRenameMerges(code);
  applyGamesLevelMerges(code);
  applyWholeTableMerges(code);
  applyPomodoroMerges(code);
}

applyLocaleMerges('en');

// Current language
let currentLanguage = 'en';

function getOwnNonEmptyTranslation(dict, key) {
  if (dict && Object.hasOwn(dict, key)) {
    const value = dict[key];
    if (value !== '') {
      return value;
    }
  }
  return null;
}

function getTranslation(lang, key) {
  const direct = getOwnNonEmptyTranslation(translations[lang], key);
  if (direct !== null) {
    return direct;
  }
  const baseLang = lang ? lang.split('_')[0] : '';
  if (baseLang && baseLang !== lang) {
    const base = getOwnNonEmptyTranslation(translations[baseLang], key);
    if (base !== null) {
      return base;
    }
  }
  const fallback = getOwnNonEmptyTranslation(translations.en, key);
  if (fallback !== null) {
    return fallback;
  }
  return key;
}

// Save language to localStorage. Returns whether the storage bridge accepted
// the write; it rejects with an explicit false instead of throwing (#969).
function saveLanguage(lang) {
  try {
    return localStorage.setItem('language', lang) !== false; // NOSONAR - the storage bridge may return false while native Storage#setItem returns void.
  } catch (error) {
    console.warn('Failed to save language:', error);
    return false;
  }
}

// --- Lazy locale loading (issue #927) -------------------------------------
// Only the en table is inline. Every other table lives in
// src/core/locales/<code>.js and is appended on demand, so a new tab never
// parses or builds the eight locales it is not using. The files register
// through window.i18n.__registerLocale() below.
const LOCALE_SCRIPT_DIR = 'src/core/locales/';
const pendingLocaleLoads = {};
const localeLoadSettlers = {};

function getLocaleBaseCode(lang) {
  return typeof lang === 'string' && lang ? lang.split('_')[0] : '';
}

function isLocaleRegistered(lang) {
  return Boolean(translations[getLocaleBaseCode(lang)]);
}

function isSupportedLocaleCode(code) {
  return SUPPORTED_LANGUAGES.some(function (language) {
    return language.code === code;
  });
}

// Appends the locale script with the same pattern bootstrap.js uses for
// scriptSources (extension-page CSP allows same-origin 'self' scripts).
function getValidatedLocaleScriptSource(source) {
  if (typeof source !== 'string') return null;
  if (!source.startsWith(LOCALE_SCRIPT_DIR) || !source.endsWith('.js')) return null;
  const code = source.slice(LOCALE_SCRIPT_DIR.length, -3);
  // Rebuild the path from the trusted SUPPORTED_LANGUAGES entry rather than
  // reusing the input string, so only allowlisted values reach script.src.
  const supported = SUPPORTED_LANGUAGES.find(function (language) {
    return language.code === code;
  });
  if (!supported) return null;
  return LOCALE_SCRIPT_DIR + supported.code + '.js';
}

function loadLocaleScript(source) {
  return new Promise(function (resolve, reject) {
    const safeSource = getValidatedLocaleScriptSource(source);
    if (!safeSource) {
      reject(new Error('Failed to load invalid locale script source'));
      return;
    }
    const script = document.createElement('script');
    script.src = safeSource;
    script.async = false;
    script.onload = resolve;
    script.onerror = function () {
      reject(new Error('Failed to load ' + safeSource));
    };
    document.body.appendChild(script);
  });
}

function settleLocaleLoad(code) {
  const settle = localeLoadSettlers[code];
  delete localeLoadSettlers[code];
  if (settle) {
    settle();
  }
}

// Resolves once the table for lang is registered — immediately for en (and
// for any unsupported code, which falls back to English), otherwise when
// src/core/locales/<code>.js registers. The promise is cached per locale so
// Settings and onboarding can both trigger it and only one script request is
// ever made.
function ensureLocale(lang) {
  const code = getLocaleBaseCode(lang);
  if (!code || !isSupportedLocaleCode(code) || isLocaleRegistered(code)) {
    return Promise.resolve();
  }
  if (pendingLocaleLoads[code]) {
    return pendingLocaleLoads[code];
  }
  const pending = new Promise(function (resolve) {
    localeLoadSettlers[code] = resolve;
    loadLocaleScript(LOCALE_SCRIPT_DIR + code + '.js').then(function () {
      if (!translations[code]) {
        console.warn('[i18n] Locale script for "' + code + '" loaded without registering a table.');
        settleLocaleLoad(code);
      }
    }, function (error) {
      console.warn('[i18n] Failed to load locale script for "' + code + '".', error);
      // Drop the cache so a later applyLanguage() call can retry the fetch.
      delete pendingLocaleLoads[code];
      settleLocaleLoad(code);
    });
  });
  pendingLocaleLoads[code] = pending;
  return pending;
}

// Called by src/core/locales/<code>.js with its raw table; applies the same
// feature-string merge passes en runs at evaluation time, then releases any
// applyLanguage() call waiting on this locale.
function registerLocale(code, table) {
  if (typeof code === 'string' && code && table && typeof table === 'object') {
    translations[code] = table;
    applyLocaleMerges(code);
  }
  settleLocaleLoad(code);
}

// Apply language to UI. Returns a promise that settles after the
// [data-i18n] sweep has run. When the locale table is already registered
// (always the case for en) the sweep stays synchronous, so the default
// profile keeps its previous behavior and makes no extra requests.
function applyLanguage(lang) {
  if (!saveLanguage(lang)) {
    // A rejected write that would desync the UI from storage (#1089):
    // surface the failure and keep applying the persisted language so a
    // reload cannot silently snap back. A missing key (nothing was ever
    // persisted) falls back to the default 'en'.
    const stored = localStorage.getItem('language') || 'en';
    if (stored !== lang) {
      if (typeof window.reportFeatureToggleSaveError === 'function') {
        window.reportFeatureToggleSaveError();
      }
      lang = stored;
    }
    // A rejected redundant re-save of the already-persisted value (the
    // boot-time applyLanguage pass) changes nothing, so sweep silently.
  }
  currentLanguage = lang;

  // Update document lang attribute
  document.documentElement.lang = lang;

  if (isLocaleRegistered(lang) || !isSupportedLocaleCode(getLocaleBaseCode(lang))) {
    sweepLanguage(lang);
    return Promise.resolve();
  }

  // Sweep only once the locale script registers its table, so non-English
  // users see real strings instead of an English flash. getTranslation keeps
  // falling back to en until then for anything rendered in the meantime.
  return ensureLocale(lang).then(function () {
    if (currentLanguage === lang) {
      sweepLanguage(lang);
    }
  });
}

function sweepLanguage(lang) {
  // Update all elements with data-i18n attribute
  const elements = document.querySelectorAll('[data-i18n]');
  elements.forEach(element => {
    const key = element.getAttribute('data-i18n');
    const translation = getTranslation(lang, key);

    // Different handling based on element type
    if (element.tagName === 'INPUT' && element.placeholder) {
      element.placeholder = translation;
    } else if (element.tagName === 'OPTION') {
      element.textContent = translation;
    } else if (element.hasAttribute('title')) {
      element.title = translation;
      if (element.hasAttribute('aria-label')) {
        element.setAttribute('aria-label', translation);
      }
    } else if (element.children.length > 0) {
      // Preserve child elements by updating only the text node.
      // This is a generic safeguard for any [data-i18n] container that nests children
      // (historically the todo filter pills with badge spans). If the element has
      // only element children (e.g., icon-only controls like #folder-popup-rename-btn),
      // try to update a nested label before falling back to aria-label.
      let textNode = null;
      for (let i = 0; i < element.childNodes.length; i++) {
        const node = element.childNodes[i];
        if (node.nodeType === Node.TEXT_NODE && node.textContent.trim().length > 0) {
          textNode = node;
          break;
        }
      }
      if (textNode) {
        textNode.textContent = translation;
      } else {
        let descendantText = null;
        try {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
            acceptNode: function (node) {
              if (!node.textContent.trim()) return NodeFilter.FILTER_REJECT;
              if (node.parentElement && node.parentElement.closest('.filter-badge')) return NodeFilter.FILTER_REJECT;
              return NodeFilter.FILTER_ACCEPT;
            }
          });
          descendantText = walker.nextNode();
        } catch (e) { void e; }
        if (descendantText) {
          descendantText.textContent = translation;
        } else {
          element.setAttribute('aria-label', translation);
        }
      }
    } else {
      element.textContent = translation;
    }
  });

  // Update elements carrying data-i18n-<attr> key attributes (placeholder, title, aria-label)
  const attributePasses = [
    ['data-i18n-placeholder', 'placeholder'],
    ['data-i18n-title', 'title'],
    ['data-i18n-aria-label', 'aria-label']
  ];
  attributePasses.forEach(([keyAttr, targetAttr]) => {
    document.querySelectorAll(`[${keyAttr}]`).forEach(element => {
      element.setAttribute(targetAttr, getTranslation(lang, element.getAttribute(keyAttr)));
    });
  });

  // Update any dynamic content that might have been added after initial load
  updateDynamicTranslations();
}

function setTextFromKey(selector, key) {
  const el = document.querySelector(selector);
  if (el) el.textContent = getTranslation(currentLanguage, key);
}

const CLEAR_COMPLETED_LABELS = [
  { selector: '#clear-completed span', key: 'clearCompletedText' },
  { selector: '#clear-completed-dialog .ai-confirm-title', key: 'clearCompletedConfirmTitle' },
  { selector: '#clear-completed-dialog .ai-confirm-message', key: 'clearCompletedConfirmMessage' },
  { selector: '#clear-completed-dialog .ai-confirm-delete', key: 'clearCompletedConfirmButton' },
  { selector: '#clear-completed-dialog .ai-confirm-cancel', key: 'cancel' }
];

const BACKGROUND_SECTION_LABELS = [
  { selector: '#bg-static-section .bg-subsection-header', key: 'background' },
  { selector: '#bg-interactive-section .bg-subsection-header', key: 'interactiveBackground' },
  { selector: '#bg-live-section .bg-subsection-header', key: 'liveBackground' },
  { selector: '#bg-static-section .bg-subsection-desc', key: 'backgroundSettingsDesc' },
  { selector: '#bg-interactive-section .bg-subsection-desc', key: 'interactiveBackgroundSettingsDesc' },
  { selector: '#bg-live-section .bg-subsection-desc', key: 'liveBackgroundSettingsDesc' },
  { selector: '#bg-rotation-section .bg-subsection-header', key: 'bgRotation' },
  { selector: '#bg-rotation-section .bg-subsection-desc', key: 'bgRotationDesc' }
];

// Update dynamic translations (for content added after initial load)
function updateDynamicTranslations() {
  // Update todo section if it exists
  const todoTitle = document.querySelector('.todo-title');
  if (todoTitle) {
    todoTitle.textContent = getTranslation(currentLanguage, 'todoList');
  }

  // Update empty state messages. The key comes from the element itself so a
  // no-results variant set by renderTodos stays translated (issue #1060);
  // the default markup carries emptyStateTitle.
  const emptyStateP = document.querySelector('.empty-state p');
  if (emptyStateP) {
    const emptyStateKey = emptyStateP.getAttribute('data-i18n') || 'emptyStateTitle';
    emptyStateP.textContent = getTranslation(currentLanguage, emptyStateKey);
  }

  const emptyStateSmall = document.querySelector('.empty-state small');
  if (emptyStateSmall) {
    emptyStateSmall.textContent = getTranslation(currentLanguage, 'emptyStateDesc');
  }
  
  // Update filter pills - legacy text-node markup only; new inner-span markup
  // is already handled by the generic [data-i18n] loop in applyLanguage
  function updateFilterPillLabel(pill, key) {
    if (!pill) return;
    const label = pill.querySelector('.filter-label');
    if (label) {
      return;
    }
    const firstTextNode = Array.from(pill.childNodes).find(function (node) {
      return node.nodeType === Node.TEXT_NODE && node.textContent.trim().length > 0;
    });
    if (firstTextNode) {
      firstTextNode.textContent = getTranslation(currentLanguage, key) + ' ';
    } else if (pill.childNodes[0] && pill.childNodes[0].nodeType === Node.TEXT_NODE) {
      pill.childNodes[0].textContent = getTranslation(currentLanguage, key) + ' ';
    } else {
      const firstElement = pill.firstElementChild;
      if (firstElement) {
        pill.insertBefore(document.createTextNode(getTranslation(currentLanguage, key) + ' '), firstElement);
      }
    }
  }

  updateFilterPillLabel(document.querySelector('.filter-pill[data-filter="all"]'), 'filterAll');
  updateFilterPillLabel(document.querySelector('.filter-pill[data-filter="pending"]'), 'filterPending');
  updateFilterPillLabel(document.querySelector('.filter-pill[data-filter="completed"]'), 'filterCompleted');
  updateFilterPillLabel(document.querySelector('.filter-pill[data-filter="overdue"]'), 'filterOverdue');
  updateFilterPillLabel(document.querySelector('.filter-pill[data-filter="today"]'), 'filterToday');
  updateFilterPillLabel(document.querySelector('.filter-pill[data-filter="high"]'), 'priorityHigh');
  updateFilterPillLabel(document.querySelector('.filter-pill[data-filter="medium"]'), 'priorityMedium');
  updateFilterPillLabel(document.querySelector('.filter-pill[data-filter="low"]'), 'priorityLow');
  
  CLEAR_COMPLETED_LABELS.forEach(({ selector, key }) => setTextFromKey(selector, key));

  // Notify other modules that language has changed so they can re-render
  window.dispatchEvent(new CustomEvent('languageChanged', {
    detail: { language: currentLanguage }
  }));

  BACKGROUND_SECTION_LABELS.forEach(({ selector, key }) => setTextFromKey(selector, key));
}

// Get translated text with optional placeholder replacement
function t(key, replacements) {
  let message = getTranslation(currentLanguage, key);
  if (replacements && typeof replacements === 'object') {
    Object.entries(replacements).forEach(([placeholder, value]) => {
      message = message.replaceAll(`{${placeholder}}`, () => value);
    });
  }
  return message;
}

// Export functions for global use
window.i18n = {
  applyLanguage,
  t,
  currentLanguage: () => currentLanguage,
  getSupportedLanguages,
  getTranslations: (code) => ({ ...translations[code] }),
  gamesTranslationKeys: GAMES_ALL_TRANSLATION_KEYS,
  ensureLocale,
  // Registration hook for src/core/locales/<code>.js — not public API.
  __registerLocale: registerLocale
};

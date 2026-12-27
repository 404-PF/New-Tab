(function () {
  const SCRIPT_BOOTSTRAP_TIMEOUT_MS = 8000;

  function markStartup(name) {
    if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
      performance.mark(name);
    }
  }
  markStartup('bootstrap:start');

  // Safe fallbacks for motion helpers. `src/core/motion.js` overwrites these
  // with the real implementation once it loads, but these keep the rest of the
  // bootstrap pipeline working if motion.js fails to load.
  window.crossfadeDelayMs = window.crossfadeDelayMs || function (duration) {
    return duration;
  };
  window.prefersReducedMotion = window.prefersReducedMotion || function () {
    return false;
  };
  window.onReducedMotionChange = window.onReducedMotionChange || function () {
    return function () {};
  };
  window.scheduleThumbnailHide = window.scheduleThumbnailHide || function (thumbnailEl, delayMs, isStale) {
    return setTimeout(function () {
      if (isStale()) return;
      thumbnailEl.classList.add('hidden');
      thumbnailEl.classList.remove('clearing');
    }, delayMs);
  };

  const scriptSources = [
    'src/data/motto.js',
    'src/data/backgrounds.js',
    'src/core/indexeddb-connection.js',
    'src/data/custom-backgrounds.js',
    'src/core/version.js',
    'src/core/utils.js',
    'src/core/recurrence.js',
    'src/core/todo-stats-core.js',
    'src/core/motion.js',
    'src/core/dom-ready.js',
    'src/core/storage-rmw.js',
    // toast.js must load before app-grid-storage.js and every feature module:
    // it is the single showToast provider all in-app notifications rely on.
    'src/core/toast.js',
    // Shared .ai-confirm-* dialog lifecycle used by todo.js and data-manager.js.
    'src/core/confirm-dialog.js',
    'src/core/app-grid-storage.js',
    'src/core/main.js',
    'src/features/timezone-clocks.js',
    'src/core/app-grid-state.js',
    // app-manager.js must execute before add-app-modal.js, context-menu.js,
    // and app-folders.js. This ordering currently relies on script.async = false
    // in loadScript(), which preserves insertion/execution order even though
    // Promise.all starts all downloads in parallel.
    // shortcuts.js loads ahead of app-manager.js so createAppIconElement can
    // bake the Alt+1..9 badges into the first paint (issue #1144); the
    // window.Shortcuts guards keep an early render harmless either way, and
    // shortcuts.js holds its own first paint until the i18n runtime that
    // languages.js installs later in this list is available.
    'src/features/shortcuts.js',
    'src/ui/app-manager.js',
    'src/features/drag-drop.js',
    'src/ui/add-app-modal.js',
    'src/ui/add-app.js',
    'src/ui/color-picker.js',
    'src/ui/font-picker.js',
    // liquid-glass-maps.js must load before liquid-glass.js, and both before
    // popover-producing consumers (context-menu.js, app-folders.js) so the
    // observer sees them in their initial state.
    'src/data/liquid-glass-maps.js',
    'src/ui/liquid-glass.js',
    'src/features/interactive-background.js',
    // Non-en locale tables are intentionally NOT listed here: languages.js
    // lazy-loads src/core/locales/<code>.js through ensureLocale() so a new
    // tab only builds the locale in use instead of all nine (issue #927).
    'src/core/languages.js',
    'src/features/pomodoro.js',
    'src/features/pomodoro-stats.js',
    // Shared lazy loader for the on-device embedding modules (issue #1186):
    // must execute before settings.js and notes.js, which delegate to
    // window.EmbeddingScripts with no local twin (PR #1187: twins drift
    // and trip the duplication gate), so both share one canonical source
    // list and one in-flight promise.
    'src/ai/embeddings/embedding-scripts.js',
    'src/ui/settings.js',
    'src/ai/conversation-validator.js',
    'src/features/data-manager.js',
    'src/features/context-menu.js',
    'src/features/app-folders.js',
    'src/core/update-checker.js',
    'src/features/todo.js',
    'src/features/todo-stats.js',
    // todo-app.js hosts the migrated todo settings and relocates the todo
    // widget into its modal, so it loads after todo.js and todo-stats.js.
    'src/features/todo-app.js',
    'src/features/eye-care-reminder.js',
    'src/features/notes.js',
    'src/features/simple-mode.js',
    'src/features/focus-mode.js',
    'src/ai/network-detector.js',
    'src/ai/offline-mode.js',
    'src/ai/openrouter.js',
    'src/ai/markdown-parser.js',
    'src/ai/ai-store.js',
    'src/ai/ai-renderer.js',
    'src/ai/ai-service.js',
    // weather-utils.js must execute before weather.js. weather-app.js is not
    // listed here: app-manager.js loads it on first open via loadFeatureScript.
    'src/features/weather-utils.js',
    'src/features/weather.js',
    'src/features/background-rotation.js',
    'src/features/auto-theme.js',
    'src/features/games/games-app.js',
    'src/features/accessibility.js'
  ];

  // Loaded after bootstrapComplete, so they never block first paint.
  const deferredScriptSources = [
    'src/features/release-notes.js',
    'src/features/onboarding.js'
  ];

  function loadScript(source) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = source;
      script.async = false;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Failed to load ${source}`));
      document.body.appendChild(script);
    });
  }
  // Shared with lazy-loaded modules (e.g. games-app.js) that need the same loader.
  window.loadScriptElement = loadScript;

  // Preload hints start the downloads now, while chrome.storage hydrates.
  // Execution still waits for the storage gate below, and the script elements
  // inserted later reuse the preloaded responses.
  function preloadScripts() {
    const head = document.head || document.documentElement;
    scriptSources.forEach(function (source) {
      const link = document.createElement('link');
      link.setAttribute('rel', 'preload');
      link.setAttribute('as', 'script');
      link.setAttribute('href', source);
      head.appendChild(link);
    });
  }
  preloadScripts();

  // Loads a non-eager module once, on first use. Concurrent callers share the
  // same promise, and a failed load can be retried.
  const featureScriptPromises = new Map();
  function loadFeatureScript(source) {
    if (!featureScriptPromises.has(source)) {
      const promise = loadScript(source).catch(function (error) {
        featureScriptPromises.delete(source);
        throw error;
      });
      featureScriptPromises.set(source, promise);
    }
    return featureScriptPromises.get(source);
  }
  window.loadFeatureScript = loadFeatureScript;

  const ready = window.__storageBridgeReady || Promise.resolve();

  // Safety timeout: if the storage bridge never resolves (chrome.storage stall)
  // this race ensures scripts are loaded after a reasonable delay. Without this
  // the New Tab stays permanently blank if __storageBridgeReady hangs.
  let fallbackTimerId;
  const fallbackPromise = new Promise(function (resolve) {
    fallbackTimerId = setTimeout(function () {
      console.warn(
        '[bootstrap] __storageBridgeReady did not resolve within ' +
        (SCRIPT_BOOTSTRAP_TIMEOUT_MS / 1000) + ' s. Forcing script load. ' +
        'Settings may use stale or default values until chrome.storage responds.'
      );
      resolve();
    }, SCRIPT_BOOTSTRAP_TIMEOUT_MS);
  });

  // Clear the fallback timeout when ready resolves or rejects to prevent
  // spurious warnings if ready wins the race
  ready.finally(function () {
    clearTimeout(fallbackTimerId);
  });

  const readyWithFallback = Promise.race([
    ready,
    fallbackPromise
  ]);

  function showErrorOverlay(failedSources) {
    const t = window.i18n && window.i18n.t
      ? function (key, fallback) {
          const result = window.i18n.t(key);
          // If translation is missing (returns the key itself or empty), use fallback
          return (result && result !== key) ? result : fallback;
        }
      : function (_k, fb) { return fb; };

    const overlay = document.createElement('div');
    overlay.id = 'bootstrap-error-overlay';
    overlay.setAttribute('style',
      'position:fixed;inset:0;z-index:99999;pointer-events:all;' +
      'display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'background:#1a1a2e;color:#e0e0e0;font-family:system-ui,-apple-system,sans-serif;' +
      'padding:2rem;text-align:center;'
    );

    const heading = document.createElement('h2');
    heading.textContent = t('bootstrapErrorTitle', 'Extension failed to load');
    heading.setAttribute('style', 'margin:0 0 1rem;font-size:1.4rem;color:#ff6b6b;');

    const description = document.createElement('p');
    description.textContent = t('bootstrapErrorDesc', 'The following module(s) could not be loaded:');
    description.setAttribute('style', 'margin:0 0 0.75rem;opacity:0.8;');

    const list = document.createElement('ul');
    list.setAttribute('style', 'list-style:none;padding:0;margin:0 0 1.5rem;');
    failedSources.forEach(function (src) {
      const item = document.createElement('li');
      item.textContent = src;
      item.setAttribute('style',
        'font-family:monospace;background:#2d2d44;padding:0.4rem 0.8rem;' +
        'margin:0.3rem 0;border-radius:4px;'
      );
      list.appendChild(item);
    });

    const hint = document.createElement('p');
    hint.textContent = t('bootstrapErrorHint', 'If the problem persists, reinstall the extension.');
    hint.setAttribute('style', 'margin:0;opacity:0.6;font-size:0.9rem;');

    const reloadBtn = document.createElement('button');
    reloadBtn.textContent = t('bootstrapErrorReload', 'Reload');
    reloadBtn.setAttribute('style',
      'margin-top:1rem;padding:0.5rem 1.5rem;border:none;border-radius:6px;' +
      'background:#ff6b6b;color:#fff;font-size:1rem;cursor:pointer;'
    );
    reloadBtn.addEventListener('click', function () { location.reload(); });
    reloadBtn.addEventListener('mouseover', function () { reloadBtn.style.background = '#e05555'; });
    reloadBtn.addEventListener('mouseout', function () { reloadBtn.style.background = '#ff6b6b'; });

    overlay.appendChild(heading);
    overlay.appendChild(description);
    overlay.appendChild(list);
    overlay.appendChild(hint);
    overlay.appendChild(reloadBtn);
    const container = document.body || document.documentElement;
    container.appendChild(overlay);
  }

  readyWithFallback.then(() => {
    // Insert all script elements once storage is ready. Downloads were already
    // started by preloadScripts(). Execution order is preserved because
    // loadScript() sets script.async = false.
    return Promise.allSettled(scriptSources.map(function (src) { return loadScript(src); }));
  }).then((results) => {
    const failedSources = [];
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        failedSources.push(scriptSources[index]);
        console.error('Failed to load script:', scriptSources[index], result.reason);
      }
    });

    if (failedSources.length > 0) {
      showErrorOverlay(failedSources);
    }

    // Every bootstrap script has now executed. Modules that read another
    // module's globals during their first paint (pomodoro-stats reads todo.js)
    // listen for this to repaint.
    markStartup('bootstrap:complete');
    window.dispatchEvent(new CustomEvent('bootstrapComplete'));

    deferredScriptSources.forEach(function (src) {
      loadFeatureScript(src).catch(function (error) {
        console.error('Failed to load deferred script:', src, error);
      });
    });
  }).catch((error) => {
    console.error('Failed to bootstrap New-Tab scripts:', error);
  });
})();

// src/features/pomodoro.js - Pomodoro focus timer

(function () {
  'use strict';

  const STORAGE_KEY = 'pomodoro';
  const TIMER_STATE_KEY = STORAGE_KEY + '_state';
  const LEASE_DURATION_MS = 5000;
  const LEADERSHIP_LOCK_NAME = 'pomodoro-leadership';
  function generateTabId() {
    return 'pomodoro-' + window.generateUuidV4();
  }

  const TAB_ID = generateTabId();
  const PHASES = { WORK: 'work', SHORT_BREAK: 'shortBreak', LONG_BREAK: 'longBreak' };

  const DEFAULTS = {
    workDuration: 25,
    shortBreakDuration: 5,
    longBreakDuration: 15,
    sessionsBeforeLongBreak: 4,
    enabled: false
  };

  function createIdleTimerState() {
    return {
      active: false,
      phase: PHASES.WORK,
      todoId: null,
      timeRemaining: 0,
      deadline: 0,
      sessionsCompleted: 0,
      paused: false,
      pauseReason: null
    };
  }

  let state = createIdleTimerState();

  let _timerInterval = null;
  let _coordinationInterval = null;
  let _isLeader = false;
  let _leadershipClaimPromise = null;
  let _warnedAboutLeadershipLocks = false;
  let _isCompletingPhase = false;
  let _stateEpoch = 0;

  function loadSettings() {
    const parsed = window.readStoredJson(STORAGE_KEY, {
      fallback: () => ({ ...DEFAULTS }),
      isValid: value => value !== null && typeof value === 'object',
      warnLabel: 'Failed to load Pomodoro settings from localStorage:'
    });
    return {
      workDuration: typeof parsed.workDuration === 'number' ? parsed.workDuration : DEFAULTS.workDuration,
      shortBreakDuration: typeof parsed.shortBreakDuration === 'number' ? parsed.shortBreakDuration : DEFAULTS.shortBreakDuration,
      longBreakDuration: typeof parsed.longBreakDuration === 'number' ? parsed.longBreakDuration : DEFAULTS.longBreakDuration,
      sessionsBeforeLongBreak: typeof parsed.sessionsBeforeLongBreak === 'number' ? parsed.sessionsBeforeLongBreak : DEFAULTS.sessionsBeforeLongBreak,
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULTS.enabled
    };
  }

  function saveSettings(settings) {
    try {
      // The storage bridge reports a rejected write by returning false instead
      // of throwing, so the result must be inspected (#1129).
      return localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)) !== false; // NOSONAR - the storage bridge may return false while native Storage#setItem returns void.
    } catch (_e) {
      console.warn('Failed to save Pomodoro settings:', _e);
      return false;
    }
  }

  function parseTimerState(raw) {
    try {
      if (!raw) return null;
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed?.active && typeof parsed.timeRemaining === 'number') {
        if (!parsed.deadline) {
          parsed.deadline = Date.now() + parsed.timeRemaining * 1000;
        }
        return parsed;
      }
    } catch (error) {
      console.warn('Failed to parse Pomodoro timer state:', error);
    }
    return null;
  }

  function loadTimerState() {
    try {
      return parseTimerState(localStorage.getItem(TIMER_STATE_KEY));
    } catch (error) {
      console.warn('Failed to load Pomodoro timer state from localStorage:', error);
      return null;
    }
  }

  // chrome.storage's callback API reports failures through chrome.runtime.lastError
  // inside the callback, which the callers below already handle. A
  // promise-returning implementation can instead reject without invoking the
  // callback at all, so the returned promise must still be observed or it becomes
  // an unhandled rejection. Only a defined return value is a promise-style area:
  // a callback-style area returns undefined and settles through its callback, so
  // racing Promise.resolve(undefined) against that callback would let a stale
  // result win before the asynchronous read returns its items.
  function observeStoragePromise(result, onFulfilled, onRejected) {
    if (result === undefined) {
      return;
    }
    Promise.resolve(result).then(onFulfilled).catch(onRejected);
  }

  // Runs a chrome.storage call and resolves once, whether it settles through its
  // callback or through a promise. `invoke` receives a `settle` function to pass
  // to the callback. `onSettle` maps every outcome (including failureValue) to the
  // resolved value, and `toPromiseValue` maps a promise's fulfilment value.
  function callStorageArea(invoke, options) {
    return new Promise(function (resolve) {
      let settled = false;
      const settle = function (value) {
        if (settled) return;
        settled = true;
        resolve(options.onSettle(value));
      };
      const fail = function (error) {
        console.warn(options.warnLabel, error);
        settle(options.failureValue);
      };

      try {
        const result = invoke(settle);
        observeStoragePromise(result, function (value) {
          settle(options.toPromiseValue ? options.toPromiseValue(value) : value);
        }, fail);
      } catch (error) {
        fail(error);
      }
    });
  }

  function loadTimerStateAsync() {
    const storageArea = globalThis.chrome?.storage?.local;
    if (!storageArea || typeof storageArea.get !== 'function') {
      return Promise.resolve(loadTimerState());
    }

    return callStorageArea(function (settle) {
      return storageArea.get(TIMER_STATE_KEY, settle);
    }, {
      warnLabel: 'Failed to load Pomodoro timer state from chrome.storage:',
      failureValue: null,
      onSettle: function (items) {
        const raw = items ? items[TIMER_STATE_KEY] : null;
        return parseTimerState(raw);
      }
    });
  }

  function saveTimerState() {
    try {
      localStorage.setItem(TIMER_STATE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn('Failed to save Pomodoro timer state to localStorage:', error);
    }
  }

  function saveTimerStateAsync() {
    const serialized = JSON.stringify(state);
    if (typeof localStorage.setItemAsync === 'function') {
      return localStorage.setItemAsync(TIMER_STATE_KEY, serialized)
        .then(function (result) {
          return result !== false;
        });
    }

    const storageArea = globalThis.chrome?.storage?.local;
    if (!storageArea || typeof storageArea.set !== 'function') {
      try {
        localStorage.setItem(TIMER_STATE_KEY, serialized);
        return Promise.resolve(true);
      } catch (error) {
        console.warn('Failed to save Pomodoro timer state to localStorage:', error);
        return Promise.resolve(false);
      }
    }

    // The cache is written before the promise resolves, for every outcome.
    return callStorageArea(function (settle) {
      return storageArea.set({ [TIMER_STATE_KEY]: serialized }, function () {
        settle(!globalThis.chrome.runtime?.lastError);
      });
    }, {
      warnLabel: 'Failed to save Pomodoro timer state to chrome.storage:',
      failureValue: false,
      toPromiseValue: function () {
        return true;
      },
      onSettle: function (success) {
        try {
          localStorage.setItem(TIMER_STATE_KEY, serialized);
        } catch (error) {
          console.warn('Failed to update Pomodoro timer cache:', error);
        }
        return success;
      }
    });
  }

  function clearTimerState() {
    try {
      localStorage.removeItem(TIMER_STATE_KEY);
    } catch (error) {
      console.warn('Failed to clear Pomodoro timer state from localStorage:', error);
    }
  }

  function withLeadershipLock(callback) {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
    if (!locks || typeof locks.request !== 'function') {
      if (!_warnedAboutLeadershipLocks) {
        console.warn('Pomodoro leadership requires the Web Locks API.');
        _warnedAboutLeadershipLocks = true;
      }
      return Promise.resolve().then(callback);
    }

    return locks.request(LEADERSHIP_LOCK_NAME, callback);
  }

  // Runs `mutate(persisted)` under the leadership lock only if the timer is still
  // the same epoch and active, and no other live tab owns the lease.
  async function runLeaderMutation(mutate) {
    if (!state.active) return false;
    const epoch = _stateEpoch;

    const changed = await withLeadershipLock(async function () {
      if (epoch !== _stateEpoch || !state.active) return false;
      const persisted = await loadTimerStateAsync();
      if (epoch !== _stateEpoch || !state.active) return false;
      if (!persisted?.active) {
        return false;
      }

      const leaseIsActive = persisted.ownerId && persisted.ownerId !== TAB_ID &&
        persisted.ownerLeaseExpiresAt > Date.now();
      if (leaseIsActive) {
        applyTimerState(persisted);
        return false;
      }

      return mutate(persisted);
    });

    return changed === true;
  }

  function markResumedAsOwner() {
    state.paused = false;
    state.pauseReason = null;
    state.ownerId = TAB_ID;
    state.ownerLeaseExpiresAt = Date.now() + LEASE_DURATION_MS;
  }

  function updateFocusButtons() {
    const i18n = window.i18n;
    document.querySelectorAll('.todo-focus-btn').forEach(function (focusBtn) {
      const isActive = state.active && state.todoId === focusBtn.dataset.todoId;
      focusBtn.classList.toggle('active', isActive);
      const stopLabel = i18n ? i18n.t('pomodoroStopFocus') : 'Stop Focus';
      const startLabel = i18n ? i18n.t('pomodoroStartFocus') : 'Start Focus';
      focusBtn.title = isActive ? stopLabel : startLabel;
    });
  }

  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function getPhaseLabel(phase) {
    const i18n = window.i18n;
    const labels = {
      work: i18n ? i18n.t('pomodoroPhaseWork') : 'Focus',
      shortBreak: i18n ? i18n.t('pomodoroPhaseShortBreak') : 'Short Break',
      longBreak: i18n ? i18n.t('pomodoroPhaseLongBreak') : 'Long Break'
    };
    return labels[phase] || phase;
  }

  function getPhaseDuration(phase) {
    const settings = loadSettings();
    switch (phase) {
      case PHASES.WORK: return settings.workDuration * 60;
      case PHASES.SHORT_BREAK: return settings.shortBreakDuration * 60;
      case PHASES.LONG_BREAK: return settings.longBreakDuration * 60;
      default: return settings.workDuration * 60;
    }
  }

  function getNextPhase(shouldCountSession) {
    const settings = loadSettings();
    if (state.phase === PHASES.WORK) {
      if (shouldCountSession === false) {
        return PHASES.SHORT_BREAK;
      }
      state.sessionsCompleted++;
      if (state.sessionsCompleted >= settings.sessionsBeforeLongBreak) {
        state.sessionsCompleted = 0;
        return PHASES.LONG_BREAK;
      }
      return PHASES.SHORT_BREAK;
    }
    return PHASES.WORK;
  }

  function createStandaloneStartControl() {
    const header = document.querySelector('.todo-header');
    if (!header) return null;

    let btn = document.getElementById('pomodoro-standalone-start');
    if (btn) return btn;

    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'pomodoro-standalone-start';
    btn.className = 'pomodoro-standalone-start';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><circle cx="12" cy="12" r="10"/><polyline points="12,6 12,12 16,14"/></svg>';
    const ring = header.querySelector('.todo-progress-ring');
    if (ring) {
      header.insertBefore(btn, ring);
    } else {
      header.appendChild(btn);
    }
    updateStandaloneStartControl();
    return btn;
  }

  function updateStandaloneStartControl() {
    const btn = document.getElementById('pomodoro-standalone-start');
    if (!btn) return;

    const enabled = loadSettings().enabled;
    btn.style.display = enabled ? '' : 'none';
    if (!enabled) return;

    const isActive = state.active && !state.todoId;
    btn.classList.toggle('active', isActive);
    const stopLabel = window.translate('pomodoroStopFocus', 'Stop Focus');
    const startLabel = window.translate('pomodoroStartFocus', 'Start Focus');
    btn.title = isActive ? stopLabel : startLabel;
  }

  function createTimerWidget() {
    let widget = document.getElementById('pomodoro-widget');
    if (widget) return widget;

    widget = document.createElement('div');
    widget.id = 'pomodoro-widget';
    widget.className = 'pomodoro-widget';
    widget.setAttribute('data-liquid-glass', 'panel');

    const display = document.createElement('div');
    display.className = 'pomodoro-display';
    const phaseEl = document.createElement('span');
    phaseEl.className = 'pomodoro-phase';
    const timeEl = document.createElement('span');
    timeEl.className = 'pomodoro-time';
    const sessionsEl = document.createElement('span');
    sessionsEl.className = 'pomodoro-sessions';
    display.appendChild(phaseEl);
    display.appendChild(timeEl);
    display.appendChild(sessionsEl);

    const controls = document.createElement('div');
    controls.className = 'pomodoro-controls';

    const startBtn = document.createElement('button');
    startBtn.className = 'pomodoro-btn pomodoro-start-btn';
    startBtn.setAttribute('data-i18n-title', 'pomodoroStartFocus');
    startBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><polygon points="5,3 19,12 5,21"/></svg>';
    controls.appendChild(startBtn);

    const pauseBtn = document.createElement('button');
    pauseBtn.className = 'pomodoro-btn pomodoro-pause-btn';
    pauseBtn.title = window.translate('pomodoroPause', 'Pause');
    pauseBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';

    const skipBtn = document.createElement('button');
    skipBtn.className = 'pomodoro-btn pomodoro-skip-btn';
    skipBtn.title = window.translate('pomodoroSkip', 'Skip');
    skipBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><polygon points="5,4 15,12 5,20"/><line x1="19" y1="5" x2="19" y2="19"/></svg>';

    const resetBtn = document.createElement('button');
    resetBtn.className = 'pomodoro-btn pomodoro-reset-btn';
    resetBtn.title = window.translate('pomodoroReset', 'Reset');
    resetBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M3 21v-5h5"/></svg>';

    controls.appendChild(pauseBtn);
    controls.appendChild(skipBtn);
    controls.appendChild(resetBtn);

    widget.appendChild(display);
    widget.appendChild(controls);
    document.body.appendChild(widget);
    return widget;
  }

  function updatePauseButton(pauseBtn) {
    pauseBtn.innerHTML = state.paused
      ? '<svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><polygon points="5,3 19,12 5,21"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
    const resumeLabel = window.translate('pomodoroResume', 'Resume');
    const pauseLabel = window.translate('pomodoroPause', 'Pause');
    pauseBtn.title = state.paused ? resumeLabel : pauseLabel;
  }

  function updateWidget() {
    updateFocusButtons();
    updateStandaloneStartControl();

    const widget = document.getElementById('pomodoro-widget');
    if (!widget) return;

    const enabled = loadSettings().enabled;
    widget.style.display = enabled ? 'flex' : 'none';
    if (!enabled) return;

    // Idle tiles show the next work session and a start control instead of
    // the running timer.
    const idle = !state.active;
    widget.classList.toggle('pomodoro-idle', idle);
    widget.querySelectorAll('.pomodoro-start-btn').forEach(btn => { btn.style.display = idle ? '' : 'none'; });
    widget.querySelectorAll('.pomodoro-pause-btn, .pomodoro-skip-btn, .pomodoro-reset-btn').forEach(btn => {
      btn.style.display = idle ? 'none' : '';
    });

    const phaseEl = widget.querySelector('.pomodoro-phase');
    const timeEl = widget.querySelector('.pomodoro-time');
    const sessionsEl = widget.querySelector('.pomodoro-sessions');
    const pauseBtn = widget.querySelector('.pomodoro-pause-btn');

    if (phaseEl) phaseEl.textContent = getPhaseLabel(idle ? PHASES.WORK : state.phase);
    if (timeEl) timeEl.textContent = formatTime(idle ? getPhaseDuration(PHASES.WORK) : state.timeRemaining);
    if (sessionsEl) {
      const sessionNumber = state.sessionsCompleted + 1;
      sessionsEl.textContent = window.translate('pomodoroSessionLabel', 'Session ' + sessionNumber, { number: String(sessionNumber) });
    }
    if (pauseBtn) {
      updatePauseButton(pauseBtn);
    }

    widget.classList.toggle('pomodoro-work', state.phase === PHASES.WORK);
    widget.classList.toggle('pomodoro-break', state.phase !== PHASES.WORK);
  }

  function sendNotification(title, message) {
    try {
      if (typeof chrome !== 'undefined' && chrome.notifications?.create) {
        chrome.notifications.create('pomodoro-' + Date.now(), {
          type: 'basic',
          iconUrl: 'icons/icon128.png',
          title: title,
          message: message
        });
      }
    } catch (_e) { /* ignore */ }
  }

  function tick() {
    if (!state.active || state.paused || !_isLeader) return;
    const epoch = _stateEpoch;

    return withLeadershipLock(async function () {
      if (epoch !== _stateEpoch || !state.active || state.paused || !_isLeader) return false;

      const persisted = await loadTimerStateAsync();
      if (epoch !== _stateEpoch || !state.active || state.paused || !_isLeader) return false;
      if (!persisted?.active || persisted.ownerId !== TAB_ID) {
        applyTimerState(persisted);
        return false;
      }

      state = persisted;
      if (!state.deadline && state.timeRemaining > 0 && !state.paused) {
        state.deadline = Date.now() + state.timeRemaining * 1000;
      }

      if (state.deadline) {
        state.timeRemaining = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
      } else {
        state.timeRemaining--;
      }

      if (state.timeRemaining <= 0) {
        completePhase();
        await saveTimerStateAsync();
        return true;
      }

      state.ownerId = TAB_ID;
      state.ownerLeaseExpiresAt = Date.now() + LEASE_DURATION_MS;
      await saveTimerStateAsync();
      updateWidget();
      return true;
    });
  }

  function getWorkNotificationBody(i18n, todoText) {
    if (!todoText) return i18n ? i18n.t('pomodoroWorkCompleteNoTaskBody') : 'Time for a break.';
    return i18n ? i18n.t('pomodoroWorkCompleteBody', { task: todoText }) : 'Task: ' + todoText;
  }

  function notifyWorkComplete(todoText, i18n) {
    sendNotification(
      i18n ? i18n.t('pomodoroWorkComplete') : 'Focus session complete!',
      getWorkNotificationBody(i18n, todoText)
    );
  }

  function notifyBreakComplete(i18n) {
    sendNotification(
      i18n ? i18n.t('pomodoroBreakComplete') : 'Break over!',
      i18n ? i18n.t('pomodoroBreakCompleteBody') : 'Ready to focus again?'
    );
  }

  function warnUnsaved(err) {
    if (arguments.length) {
      console.warn('Focus session was not saved to focus stats:', err);
    } else {
      console.warn('Focus session was not saved to focus stats.');
    }
  }

  function shouldRecordPhase(opts) {
    return !opts || opts.record !== false;
  }

  function tryRecordWorkSession(todoId) {
    try {
      const minutes = Math.round(getPhaseDuration(PHASES.WORK) / 60);
      const detail = { minutes: minutes, todoId: todoId };
      if (typeof window.recordPomodoroSession === 'function') {
        // Focus stats toast their own save failures; warn here so the timer
        // log still carries the dropped session (#1239).
        const recorded = window.recordPomodoroSession(detail);
        if (recorded && typeof recorded.then === 'function') {
          recorded.then((saved) => {
            if (saved === false) warnUnsaved();
          }).catch((err) => {
            warnUnsaved(err);
          });
        } else if (recorded === false) {
          warnUnsaved();
        }
      } else {
        try {
          window.dispatchEvent(new CustomEvent('pomodoroSessionCompleted', { detail: detail }));
        } catch (_e2) { /* ignore */ }
      }
    } catch (e) {
      console.warn('Failed to record pomodoro session:', e);
    }
  }

  function advancePhase(opts) {
    const shouldRecord = shouldRecordPhase(opts);
    const nextPhase = getNextPhase(shouldRecord);
    state.phase = nextPhase;
    state.timeRemaining = getPhaseDuration(nextPhase);
    state.appliedPhaseDuration = state.timeRemaining;
    state.deadline = Date.now() + state.timeRemaining * 1000;
    state.ownerId = TAB_ID;
    state.ownerLeaseExpiresAt = Date.now() + LEASE_DURATION_MS;
    if (!opts || opts.persist !== false) saveTimerState();
    updateWidget();
  }

  function onPhaseComplete(opts) {
    if (!state.active || !_isLeader) return;
    const shouldRecord = shouldRecordPhase(opts);
    const isWork = state.phase === PHASES.WORK;
    const i18n = window.i18n;
    if (isWork) {
      if (shouldRecord) {
        notifyWorkComplete(getTodoText(state.todoId), i18n);
        tryRecordWorkSession(state.todoId);
      }
    } else if (shouldRecord) {
      notifyBreakComplete(i18n);
    }
    advancePhase(opts);
  }

  function completePhase(opts) {
    if (_isCompletingPhase || !state.active || !_isLeader) return;
    _isCompletingPhase = true;
    try {
      onPhaseComplete(opts);
    } finally {
      _isCompletingPhase = false;
    }
  }

  function getTodoText(todoId) {
    if (!todoId) return '';
    try {
      const raw = localStorage.getItem('todos');
      if (!raw) return '';
      const todos = JSON.parse(raw);
      if (!Array.isArray(todos)) return '';
      const todo = todos.find(function (t) { return t.id === todoId; });
      return todo ? todo.text : '';
    } catch (_e) {
      console.warn('Failed to parse todos from localStorage:', _e);
      return '';
    }
  }

  function resetTimerStateLocally() {
    state.active = false;
    state.phase = PHASES.WORK;
    state.todoId = null;
    state.timeRemaining = 0;
    state.deadline = 0;
    state.sessionsCompleted = 0;
    state.paused = false;
    state.pauseReason = null;
    state.ownerId = null;
    state.ownerLeaseExpiresAt = 0;
    _isLeader = false;
    stopInterval();
    stopCoordinationInterval();
    clearTimerState();
    updateWidget();
  }

  function startTimer(todoId) {
    if (!loadSettings().enabled) return;

    const epoch = ++_stateEpoch;
    resetTimerStateLocally();

    state.active = true;
    state.phase = PHASES.WORK;
    state.todoId = todoId;
    state.timeRemaining = getPhaseDuration(PHASES.WORK);
    state.appliedPhaseDuration = state.timeRemaining;
    state.deadline = Date.now() + state.timeRemaining * 1000;
    state.paused = false;
    state.pauseReason = null;
    state.ownerId = TAB_ID;
    state.ownerLeaseExpiresAt = Date.now() + LEASE_DURATION_MS;
    _isLeader = false;

    createTimerWidget();
    updateWidget();

    return withLeadershipLock(async function () {
      if (epoch !== _stateEpoch || !state.active || state.todoId !== todoId) return false;

      _isLeader = true;
      await saveTimerStateAsync();
      if (epoch !== _stateEpoch || !state.active || state.todoId !== todoId) return false;

      stopCoordinationInterval();
      startInterval();
      updateWidget();
      return true;
    });
  }

  function stopTimer() {
    const epoch = ++_stateEpoch;
    resetTimerStateLocally();

    runTimerAction('stop', () => withLeadershipLock(async function () {
      if (epoch !== _stateEpoch) return false;
      await saveTimerStateAsync();
      return true;
    }));
  }

  async function togglePause() {
    return runLeaderMutation(async function (persisted) {
      state = persisted;
      if (state.paused) {
        if (state.timeRemaining > 0) {
          state.deadline = Date.now() + state.timeRemaining * 1000;
        }
        markResumedAsOwner();
        _isLeader = true;
        stopCoordinationInterval();
        await saveTimerStateAsync();
        startInterval();
      } else {
        state.paused = true;
        if (state.deadline) {
          state.timeRemaining = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
        }
        state.deadline = 0;
        state.pauseReason = 'manual';
        state.ownerId = null;
        state.ownerLeaseExpiresAt = 0;
        _isLeader = false;
        stopInterval();
        await saveTimerStateAsync();
      }

      updateWidget();
      return true;
    });
  }

  async function skipPhase() {
    return runLeaderMutation(async function (persisted) {
      const wasPaused = persisted.paused;
      state = persisted;
      _isLeader = true;
      stopCoordinationInterval();

      completePhase({ record: false, persist: false });
      if (wasPaused) {
        state.deadline = Date.now() + state.timeRemaining * 1000;
        markResumedAsOwner();
      }
      await saveTimerStateAsync();
      updateWidget();
      startInterval();
      return true;
    });
  }

  function startInterval() {
    stopInterval();
    if (!state.active || state.paused || !_isLeader) return;
    _timerInterval = window.createVisibilityTimer(tick, 1000);
  }

  function stopInterval() {
    if (_timerInterval) {
      _timerInterval.destroy();
      _timerInterval = null;
    }
  }

  // The coordination poll only guards lease expiry (LEASE_DURATION_MS) and
  // cross-tab updates already arrive push-style through subscribeToTimerStateChanges,
  // so it runs at lease cadence and pauses with the tab like every other timer here.
  function startCoordinationInterval() {
    if (_coordinationInterval || !state.active || _isLeader) return;
    _coordinationInterval = window.createVisibilityTimer(reconcileTimerState, LEASE_DURATION_MS);
  }

  function stopCoordinationInterval() {
    if (_coordinationInterval) {
      _coordinationInterval.destroy();
      _coordinationInterval = null;
    }
  }

  function applyTimerState(nextState) {
    if (!nextState?.active) {
      _isLeader = false;
      stopInterval();
      stopCoordinationInterval();
      state = createIdleTimerState();
      updateWidget();
      return;
    }

    const wasLeader = _isLeader;
    state = nextState;
    if (!state.deadline && state.timeRemaining > 0 && !state.paused) {
      state.deadline = Date.now() + state.timeRemaining * 1000;
    }
    startCoordinationInterval();
    if (state.ownerId === TAB_ID) {
      _isLeader = true;
      stopCoordinationInterval();
      if (!state.paused && (!wasLeader || !_timerInterval)) startInterval();
    } else {
      _isLeader = false;
      stopInterval();
      startCoordinationInterval();
    }
    updateWidget();
  }

  function claimLeadership(allowPaused) {
    if (_leadershipClaimPromise) return _leadershipClaimPromise;
    const epoch = _stateEpoch;

    _leadershipClaimPromise = withLeadershipLock(async function () {
      if (epoch !== _stateEpoch) return false;
      const persisted = await loadTimerStateAsync();
      if (epoch !== _stateEpoch) return false;
      if (!persisted?.active || (persisted.paused && !allowPaused)) return false;

      const leaseIsActive = persisted.ownerId && persisted.ownerId !== TAB_ID &&
        persisted.ownerLeaseExpiresAt > Date.now();
      if (leaseIsActive) {
        applyTimerState(persisted);
        return false;
      }

      state = persisted;
      if (!state.deadline && state.timeRemaining > 0 && !state.paused) {
        state.deadline = Date.now() + state.timeRemaining * 1000;
      }
      state.ownerId = TAB_ID;
      state.ownerLeaseExpiresAt = Date.now() + LEASE_DURATION_MS;
      _isLeader = true;
      if (!(allowPaused && persisted.paused)) await saveTimerStateAsync();
      updateWidget();
      stopCoordinationInterval();
      startInterval();
      return true;
    }).then(function (result) {
      return result === true;
    }).finally(function () {
      _leadershipClaimPromise = null;
    });

    return _leadershipClaimPromise;
  }

  async function reconcileTimerState() {
    if (_isLeader) return;
    const persisted = loadTimerState();
    if (!persisted) {
      if (state.active) applyTimerState(null);
      return;
    }

    const ownsLease = persisted.ownerId === TAB_ID;
    const leaseIsActive = persisted.ownerId && !ownsLease && persisted.ownerLeaseExpiresAt > Date.now();
    if (leaseIsActive) {
      applyTimerState(persisted);
      return;
    }
    if (!_isLeader && persisted.active && !persisted.paused) {
      await claimLeadership();
      return;
    }
    applyTimerState(persisted);
  }

  function handleTimerStateChange(newValue) {
    if (!newValue) {
      applyTimerState(null);
      return;
    }
    try {
      const parsed = JSON.parse(newValue);
      if (parsed?.active && typeof parsed.timeRemaining === 'number') {
        applyTimerState(parsed);
      }
    } catch (error) {
      console.warn('Failed to reconcile Pomodoro timer state change:', error);
    }
  }

  function subscribeToTimerStateChanges() {
    window.addEventListener('storage', function (event) {
      if (event.key === TIMER_STATE_KEY) handleTimerStateChange(event.newValue);
    });

    if (typeof window.chrome?.storage?.onChanged?.addListener === 'function') {
      window.chrome.storage.onChanged.addListener(function (changes, areaName) {
        if (areaName === 'local' && changes[TIMER_STATE_KEY]) {
          handleTimerStateChange(changes[TIMER_STATE_KEY].newValue);
        }
      });
    }
  }

  function addFocusButtonToTodoActions(todoActions, todoId) {
    const settings = loadSettings();
    if (!settings.enabled) return;

    const focusBtn = document.createElement('button');
    focusBtn.className = 'todo-focus-btn';
    focusBtn.dataset.todoId = todoId;
    const isActive = state.active && state.todoId === todoId;
    focusBtn.classList.toggle('active', isActive);
    const i18n = window.i18n;
    const stopLabel = i18n ? i18n.t('pomodoroStopFocus') : 'Stop Focus';
    const startLabel = i18n ? i18n.t('pomodoroStartFocus') : 'Start Focus';
    focusBtn.title = isActive ? stopLabel : startLabel;
    focusBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><circle cx="12" cy="12" r="10"/><polyline points="12,6 12,12 16,14"/></svg>';
    todoActions.appendChild(focusBtn);
  }

  // Click handlers cannot await, so surface failures of the async timer actions
  // instead of leaving them as unhandled rejections. The action still runs
  // synchronously at call time; a synchronous throw or a rejected returned
  // promise is logged instead of escaping the handler unobserved.
  function runTimerAction(name, action) {
    try {
      Promise.resolve(action()).catch(function (error) {
        console.error(`Pomodoro ${name} action failed:`, error);
      });
    } catch (error) {
      console.error(`Pomodoro ${name} action failed:`, error);
    }
  }

  function handleTodoClick(e) {
    const focusBtn = e.target.closest('.todo-focus-btn');
    if (focusBtn) {
      e.stopPropagation();
      const todoId = focusBtn.dataset.todoId;
      if (state.active && state.todoId === todoId) {
        stopTimer();
      } else {
        runTimerAction('start', () => startTimer(todoId));
      }
    }
  }

  function handleWidgetClick(e) {
    const widgetStartBtn = e.target.closest('.pomodoro-start-btn');
    if (widgetStartBtn) {
      runTimerAction('start', () => startTimer(null));
      return;
    }
    const standaloneBtn = e.target.closest('.pomodoro-standalone-start');
    if (standaloneBtn) {
      e.stopPropagation();
      if (state.active && !state.todoId) {
        stopTimer();
      } else {
        runTimerAction('start', () => startTimer(null));
      }
      return;
    }
    const pauseBtn = e.target.closest('.pomodoro-pause-btn');
    if (pauseBtn) {
      runTimerAction('pause', () => togglePause());
      return;
    }
    const skipBtn = e.target.closest('.pomodoro-skip-btn');
    if (skipBtn) {
      runTimerAction('skip', () => skipPhase());
      return;
    }
    const resetBtn = e.target.closest('.pomodoro-reset-btn');
    if (resetBtn) {
      runTimerAction('reset', () => resetCurrentPhase());
    }
  }

  async function resetCurrentPhase() {
    return runLeaderMutation(async function (persisted) {
      state = persisted;
      _isLeader = true;
      stopCoordinationInterval();
      state.timeRemaining = getPhaseDuration(state.phase);
      state.appliedPhaseDuration = state.timeRemaining;
      state.deadline = Date.now() + state.timeRemaining * 1000;
      markResumedAsOwner();
      await saveTimerStateAsync();
      updateWidget();
      startInterval();
      return true;
    });
  }

  function initPomodoro() {
    subscribeToTimerStateChanges();
    createStandaloneStartControl();
    window.addEventListener('languageChanged', updateStandaloneStartControl);

    // A closing tab must not leave a coordination poll (or its lease reconcile)
    // pending; pagehide fires on navigation and tab/window close alike. A
    // persisted pagehide only parks the page in the back-forward cache, so the
    // poll must survive for a restored non-leader to reconcile an expired lease.
    window.addEventListener('pagehide', function (event) {
      if (event.persisted) return;
      stopCoordinationInterval();
    });

    const saved = loadTimerState();
    createTimerWidget();
    if (window.applyGridPlacement) window.applyGridPlacement();
    updateWidget();
    if (saved) {
      state = saved;
      updateWidget();
      if (state.active) {
        startCoordinationInterval();
        if (!state.paused) claimLeadership();
      }
    }

    document.addEventListener('visibilitychange', function () {
      if (!state.active || !_isLeader) return;
      const epoch = _stateEpoch;

      runTimerAction('visibilitychange', () => withLeadershipLock(async function () {
        if (epoch !== _stateEpoch || !state.active || !_isLeader) return false;
        const persisted = await loadTimerStateAsync();
        if (epoch !== _stateEpoch || !state.active || !_isLeader) return false;
        if (!persisted?.active || persisted.ownerId !== TAB_ID) {
          applyTimerState(persisted);
          return false;
        }

        state = persisted;
        if (document.hidden && !state.paused) {
          if (state.deadline) {
            state.timeRemaining = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
          }
          state.deadline = 0;
          state.paused = true;
          state.pauseReason = 'visibility';
          state.ownerId = TAB_ID;
          state.ownerLeaseExpiresAt = Date.now() + LEASE_DURATION_MS;
          stopInterval();
          await saveTimerStateAsync();
          updateWidget();
        } else if (!document.hidden && state.paused && state.pauseReason === 'visibility') {
          state.deadline = Date.now() + state.timeRemaining * 1000;
          markResumedAsOwner();
          await saveTimerStateAsync();
          updateWidget();
          startInterval();
        }
        return true;
      }));
    });

    document.addEventListener('click', handleTodoClick);
    document.addEventListener('click', handleWidgetClick);
  }

  function applyPomodoroEnabled() {
    if (!loadSettings().enabled && state.active) {
      stopTimer();
    }
    createStandaloneStartControl();
    updateStandaloneStartControl();
    createTimerWidget();
    if (window.applyGridPlacement) window.applyGridPlacement();
    updateWidget();
    const pomodoroSettled = typeof localStorage.whenWriteSettled === 'function'
      ? localStorage.whenWriteSettled('pomodoro')
      : Promise.resolve();
    pomodoroSettled.then(() => {
      if (window.applyGridPlacement) window.applyGridPlacement();
      updateWidget();
    });
  }

  // A zero remainder is left to the tick handler, which completes the phase.
  function rescaleActivePhase(previousDuration, newDuration) {
    const remaining = state.paused || !state.deadline
      ? state.timeRemaining
      : Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
    const elapsed = Math.max(0, previousDuration - remaining);
    state.timeRemaining = !state.paused && remaining === 0
      ? 0
      : Math.max(0, newDuration - elapsed);
    state.appliedPhaseDuration = newDuration;
    state.deadline = state.paused ? 0 : Date.now() + state.timeRemaining * 1000;
  }

  // Rescales the active phase, saves and renders it synchronously, then queues
  // a lock-guarded async save that is dropped if another change bumps the epoch.
  function rescaleAndPersistPhase(previousDuration, newDuration, actionName) {
    const epoch = ++_stateEpoch;
    rescaleActivePhase(previousDuration, newDuration);
    saveTimerState();
    updateWidget();

    runTimerAction(actionName, () => withLeadershipLock(async function () {
      if (epoch !== _stateEpoch || !state.active) return false;
      const saved = await saveTimerStateAsync();
      if (!saved) {
        console.warn('Pomodoro timer state was not saved to chrome.storage; retrying once.');
        return saveTimerStateAsync();
      }
      return true;
    }));
  }

  function savePomodoroDurations(durations) {
    const settings = loadSettings();
    const previousDuration = state.active ? getPhaseDuration(state.phase) : null;
    Object.assign(settings, durations);
    const persisted = saveSettings(settings);
    if (!persisted) return false;
    updateStandaloneStartControl();
    if (state.active) {
      const newDuration = getPhaseDuration(state.phase);
      if (newDuration !== previousDuration) {
        rescaleAndPersistPhase(previousDuration, newDuration, 'saveDurations');
      }
    }
    return true;
  }

  // The live phase may have been re-derived from a duration the bridge later
  // rolled back, so snap it to the persisted settings instead of letting the
  // widget and the pomodoro key disagree (#1129).
  function resyncPomodoroTimer() {
    if (!state.active || typeof state.appliedPhaseDuration !== 'number') return;
    const settingsDuration = getPhaseDuration(state.phase);
    if (state.appliedPhaseDuration === settingsDuration) return;

    rescaleAndPersistPhase(state.appliedPhaseDuration, settingsDuration, 'resyncDurations');
  }

  window.startPomodoro = startTimer;
  window.stopPomodoro = stopTimer;
  window.togglePomodoroPause = togglePause;
  window.loadPomodoroSettings = loadSettings;
  window.applyPomodoroEnabled = applyPomodoroEnabled;
  window.savePomodoroDurations = savePomodoroDurations;
  window.resyncPomodoroTimer = resyncPomodoroTimer;
  window.addFocusButtonToTodoActions = addFocusButtonToTodoActions;

  window.onDomReady(initPomodoro);
})();

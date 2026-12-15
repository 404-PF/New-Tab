import { injectScript } from './helpers/inject-script.js';
import { failStorageWritesFor, flushDeferredFailureSync } from './helpers/storage-write-failures.js';

beforeAll(() => {
  injectScript('src/core/dom-ready.js');
  injectScript('src/core/utils.js');
  injectScript('src/core/toast.js');
  injectScript('src/features/pomodoro-stats.js');
});

beforeEach(() => {
  localStorage.clear();
});

function getToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}


describe('Pomodoro stats persistence', () => {
  it('loadPomodoroStats returns empty stats when localStorage is empty', () => {
    const stats = loadPomodoroStats();
    expect(stats).toEqual({ days: {}, byDateTodos: {} });
  });

  it('savePomodoroStats persists to localStorage', async () => {
    const today = getToday();
    const stats = { days: { [today]: { sessions: 2, minutes: 50 } }, byDateTodos: {} };
    // The storage bridge exposes setItemAsync, so the save resolves to the result.
    expect(await savePomodoroStats(stats)).toBe(true);
    const loaded = loadPomodoroStats();
    expect(loaded.days[today].sessions).toBe(2);
    expect(loaded.days[today].minutes).toBe(50);
  });

  it('savePomodoroStats reports false when persistence throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spy = vi.spyOn(localStorage, 'setItemAsync').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    try {
      expect(await savePomodoroStats({ days: {}, byDateTodos: {} })).toBe(false);
    } finally {
      spy.mockRestore();
      warnSpy.mockRestore();
    }
    expect(loadPomodoroStats()).toEqual({ days: {}, byDateTodos: {} });
  });

  it('savePomodoroStats reports false when synchronous setItem throws without the bridge', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const original = localStorage.setItemAsync;
    delete localStorage.setItemAsync;
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    try {
      expect(savePomodoroStats({ days: {}, byDateTodos: {} })).toBe(false);
    } finally {
      spy.mockRestore();
      if (original) localStorage.setItemAsync = original;
      warnSpy.mockRestore();
    }
    expect(loadPomodoroStats()).toEqual({ days: {}, byDateTodos: {} });
  });

  it('savePomodoroStats observes asynchronous persistence failures', async () => {
    const original = localStorage.setItemAsync;
    localStorage.setItemAsync = vi.fn().mockResolvedValue(false);
    try {
      expect(await savePomodoroStats({ days: {}, byDateTodos: {} })).toBe(false);
    } finally {
      if (original) localStorage.setItemAsync = original;
      else delete localStorage.setItemAsync;
    }
    expect(loadPomodoroStats()).toEqual({ days: {}, byDateTodos: {} });
  });

  it('loadPomodoroStats handles corrupted data gracefully', () => {
    localStorage.setItem('pomodoroStats', '{invalid json');
    const stats = loadPomodoroStats();
    expect(stats).toEqual({ days: {}, byDateTodos: {} });
  });

  it('loadPomodoroStats handles non-object days gracefully', () => {
    localStorage.setItem('pomodoroStats', JSON.stringify({ days: 'not-an-object' }));
    const stats = loadPomodoroStats();
    expect(stats).toEqual({ days: {}, byDateTodos: {} });
  });

  it('loadPomodoroStats handles non-object byDateTodos gracefully', () => {
    localStorage.setItem('pomodoroStats', JSON.stringify({ days: {}, byDateTodos: 'bad' }));
    const stats = loadPomodoroStats();
    expect(stats.byDateTodos).toEqual({});
  });
});

describe('Pomodoro stats recording', () => {
  it('recordPomodoroSession increments today sessions and minutes', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    recordPomodoroSession({ minutes: 25 });
    const stats = loadPomodoroStats();
    expect(stats.days[getToday()].sessions).toBe(1);
    expect(stats.days[getToday()].minutes).toBe(25);
  });

  it('recordPomodoroSession increments existing count', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    recordPomodoroSession({ minutes: 25 });
    recordPomodoroSession({ minutes: 25 });
    const stats = loadPomodoroStats();
    expect(stats.days[getToday()].sessions).toBe(2);
    expect(stats.days[getToday()].minutes).toBe(50);
  });

  it('does not record when disabled', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'false');
    recordPomodoroSession({ minutes: 25 });
    const stats = loadPomodoroStats();
    expect(stats.days[getToday()]).toBeUndefined();
  });

  it('returns false and does not dispatch when persistence fails', async () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    const today = getToday();
    savePomodoroStats({
      days: { [today]: { sessions: 2, minutes: 50 } },
      byDateTodos: {}
    });

    renderPomodoroStats();
    const todayEl = document.getElementById('pomodoro-stats-today');
    expect(todayEl.textContent).toBe('2');

    let updated = false;
    const handler = () => { updated = true; };
    window.addEventListener('pomodoroStatsUpdated', handler);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spy = vi.spyOn(localStorage, 'setItemAsync').mockImplementationOnce(() => {
      throw new Error('quota exceeded');
    });
    let result;
    try {
      result = await recordPomodoroSession({ minutes: 25 });
    } finally {
      window.removeEventListener('pomodoroStatsUpdated', handler);
      spy.mockRestore();
      warnSpy.mockRestore();
    }

    expect(result).toBe(false);
    expect(loadPomodoroStats().days[today]).toEqual({ sessions: 2, minutes: 50 });
    expect(todayEl.textContent).toBe('2');
    expect(updated).toBe(false);
  });

  it('does not paint or dispatch before asynchronous persistence succeeds', async () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    const today = getToday();
    await savePomodoroStats({
      days: { [today]: { sessions: 2, minutes: 50 } },
      byDateTodos: {}
    });

    renderPomodoroStats();
    const todayEl = document.getElementById('pomodoro-stats-today');
    expect(todayEl.textContent).toBe('2');

    let updated = false;
    const handler = () => { updated = true; };
    window.addEventListener('pomodoroStatsUpdated', handler);

    let resolveWrite;
    const original = localStorage.setItemAsync;
    localStorage.setItemAsync = vi.fn(() => new Promise(resolve => {
      resolveWrite = resolve;
    }));

    try {
      const resultPromise = recordPomodoroSession({ minutes: 25 });
      expect(resultPromise).toBeInstanceOf(Promise);
      expect(todayEl.textContent).toBe('2');
      expect(updated).toBe(false);

      resolveWrite(false);
      expect(await resultPromise).toBe(false);
      expect(todayEl.textContent).toBe('2');
      expect(updated).toBe(false);
    } finally {
      window.removeEventListener('pomodoroStatsUpdated', handler);
      if (original) localStorage.setItemAsync = original;
      else delete localStorage.setItemAsync;
    }

    expect(loadPomodoroStats().days[today]).toEqual({ sessions: 2, minutes: 50 });
  });

  it('paints and dispatches after asynchronous persistence succeeds', async () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    const today = getToday();
    await savePomodoroStats({
      days: { [today]: { sessions: 2, minutes: 50 } },
      byDateTodos: {}
    });

    renderPomodoroStats();
    const todayEl = document.getElementById('pomodoro-stats-today');
    expect(todayEl.textContent).toBe('2');

    let updated = false;
    const handler = () => { updated = true; };
    window.addEventListener('pomodoroStatsUpdated', handler);

    const original = localStorage.setItemAsync;
    let resolveWrite;
    localStorage.setItemAsync = vi.fn((key, value) => new Promise(resolve => {
      resolveWrite = (success) => {
        if (success) localStorage.setItem(key, value);
        resolve(success);
      };
    }));

    try {
      const resultPromise = recordPomodoroSession({ minutes: 25 });
      expect(resultPromise).toBeInstanceOf(Promise);
      expect(todayEl.textContent).toBe('2');
      expect(updated).toBe(false);

      resolveWrite(true);
      expect(await resultPromise).toBe(true);
      expect(todayEl.textContent).toBe('3');
      expect(updated).toBe(true);
    } finally {
      window.removeEventListener('pomodoroStatsUpdated', handler);
      if (original) localStorage.setItemAsync = original;
      else delete localStorage.setItemAsync;
    }

    expect(loadPomodoroStats().days[today]).toEqual({ sessions: 3, minutes: 75 });
  });

  it('returns false and leaves rendered data unchanged when clearing fails', async () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    const today = getToday();
    savePomodoroStats({
      days: { [today]: { sessions: 2, minutes: 50 } },
      byDateTodos: {}
    });
    renderPomodoroStats();

    const todayEl = document.getElementById('pomodoro-stats-today');
    const heatmap = document.getElementById('pomodoro-stats-heatmap');
    expect(todayEl.textContent).toBe('2');
    const heatmapBefore = heatmap.innerHTML;

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spy = vi.spyOn(localStorage, 'setItemAsync').mockImplementationOnce(() => {
      throw new Error('quota exceeded');
    });
    let result;
    try {
      result = await clearPomodoroStats();
    } finally {
      spy.mockRestore();
      warnSpy.mockRestore();
    }

    expect(result).toBe(false);
    expect(loadPomodoroStats().days[today]).toEqual({ sessions: 2, minutes: 50 });
    expect(todayEl.textContent).toBe('2');
    expect(heatmap.innerHTML).toBe(heatmapBefore);
  });

  it('leaves rendered data unchanged when asynchronous clearing fails', async () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    const today = getToday();
    await savePomodoroStats({
      days: { [today]: { sessions: 2, minutes: 50 } },
      byDateTodos: {}
    });
    renderPomodoroStats();

    const todayEl = document.getElementById('pomodoro-stats-today');
    const heatmap = document.getElementById('pomodoro-stats-heatmap');
    expect(todayEl.textContent).toBe('2');
    const heatmapBefore = heatmap.innerHTML;

    const original = localStorage.setItemAsync;
    localStorage.setItemAsync = vi.fn().mockResolvedValue(false);
    try {
      expect(await clearPomodoroStats()).toBe(false);
    } finally {
      if (original) localStorage.setItemAsync = original;
      else delete localStorage.setItemAsync;
    }

    expect(loadPomodoroStats().days[today]).toEqual({ sessions: 2, minutes: 50 });
    expect(todayEl.textContent).toBe('2');
    expect(heatmap.innerHTML).toBe(heatmapBefore);
  });

  it('records byDateTodos attribution when todoId provided', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    recordPomodoroSession({ minutes: 25, todoId: 'todo-123' });
    const stats = loadPomodoroStats();
    expect(stats.byDateTodos[getToday()]['todo-123']).toBe(25);
  });

  it('accumulates byDateTodos minutes for same todo', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    recordPomodoroSession({ minutes: 25, todoId: 'todo-123' });
    recordPomodoroSession({ minutes: 25, todoId: 'todo-123' });
    const stats = loadPomodoroStats();
    expect(stats.byDateTodos[getToday()]['todo-123']).toBe(50);
  });
});

describe('Pomodoro stats getters', () => {
  it('getPomodoroSessionsToday returns 0 when no stats exist', () => {
    expect(getPomodoroSessionsToday()).toBe(0);
    expect(getPomodoroMinutesToday()).toBe(0);
  });

  it('getPomodoroSessionsThisWeek sums sessions from Sunday', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    recordPomodoroSession({ minutes: 25 });
    recordPomodoroSession({ minutes: 25 });
    expect(getPomodoroSessionsThisWeek()).toBe(2);
    expect(getPomodoroMinutesThisWeek()).toBe(50);
  });

  it('handles legacy numeric day entries', () => {
    const today = getToday();
    savePomodoroStats({ days: { [today]: 3 }, byDateTodos: {} });
    expect(getPomodoroSessionsToday()).toBe(3);
  });
});

describe('Pomodoro stats clear', () => {
  it('clearPomodoroStats resets all data', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    recordPomodoroSession({ minutes: 25 });
    recordPomodoroSession({ minutes: 25 });
    clearPomodoroStats();
    const stats = loadPomodoroStats();
    expect(stats).toEqual({ days: {}, byDateTodos: {} });
  });
});

describe('Pomodoro stats heatmap', () => {
  it('renders heatmap cells when panel is visible', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    applyPomodoroStatsVisibility();
    renderPomodoroStats();
    const heatmap = document.getElementById('pomodoro-stats-heatmap');
    expect(heatmap).toBeTruthy();
    expect(heatmap.children.length).toBe(30);
  });

  it('heatmap cells have level attributes', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    applyPomodoroStatsVisibility();
    renderPomodoroStats();
    const cells = document.querySelectorAll('#pomodoro-stats-heatmap .heatmap-cell');
    cells.forEach(cell => {
      expect(cell.dataset.level).toBeDefined();
    });
  });

  it('getPomodoroHeatLevel buckets correctly', () => {
    expect(getPomodoroHeatLevel(0, 5)).toBe(0);
    expect(getPomodoroHeatLevel(1, 1)).toBe(1);
    expect(getPomodoroHeatLevel(1, 10)).toBe(1);
    expect(getPomodoroHeatLevel(5, 10)).toBe(2);
    expect(getPomodoroHeatLevel(9, 10)).toBe(3);
  });
});

describe('Pomodoro stats visibility', () => {
  it('panel is hidden when stats are disabled', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'false');
    applyPomodoroStatsVisibility();
    const panel = document.getElementById('pomodoro-stats-panel');
    expect(panel.style.display).toBe('none');
  });

  it('panel is visible when stats are enabled', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    applyPomodoroStatsVisibility();
    const panel = document.getElementById('pomodoro-stats-panel');
    expect(panel.style.display).not.toBe('none');
  });

  it('toggle button is hidden when stats are disabled', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'false');
    applyPomodoroStatsVisibility();
    const toggle = document.getElementById('pomodoro-stats-toggle');
    expect(toggle.style.display).toBe('none');
  });

  it('toggle button is visible when stats are enabled', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    applyPomodoroStatsVisibility();
    const toggle = document.getElementById('pomodoro-stats-toggle');
    expect(toggle.style.display).not.toBe('none');
  });
});

describe('Pomodoro stats setting', () => {
  it('loadPomodoroStatsEnabled returns false by default', () => {
    expect(loadPomodoroStatsEnabled()).toBe(false);
  });

  it('loadPomodoroStatsEnabled reads localStorage', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    expect(loadPomodoroStatsEnabled()).toBe(true);
  });

  it('loadPomodoroStatsEnabled returns false for non-true values', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'false');
    expect(loadPomodoroStatsEnabled()).toBe(false);
  });
});

describe('Pomodoro completion event', () => {
  it('records session when pomodoroSessionCompleted event is dispatched', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    const before = getPomodoroSessionsToday();
    window.dispatchEvent(new CustomEvent('pomodoroSessionCompleted', { detail: { minutes: 25 } }));
    expect(getPomodoroSessionsToday()).toBe(before + 1);
  });

  it('dispatches pomodoroStatsUpdated when session recorded', async () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    let updated = false;
    const handler = () => { updated = true; };
    window.addEventListener('pomodoroStatsUpdated', handler);
    try {
      // The event fires once the asynchronous bridge write is confirmed.
      await recordPomodoroSession({ minutes: 25 });
    } finally {
      window.removeEventListener('pomodoroStatsUpdated', handler);
    }
    expect(updated).toBe(true);
  });
});

function isoDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('Pomodoro stats parse caching', () => {
  it('getPomodoroAverageMinutes parses the key exactly once', () => {
    // Sync the module parse cache with the (empty) store so the call is cold.
    loadPomodoroStats();
    const days = {};
    for (let i = 0; i < 30; i++) days[isoDaysAgo(i)] = { sessions: 2, minutes: 50 };
    const raw = JSON.stringify({ days, byDateTodos: {} });
    localStorage.setItem('pomodoroStats', raw);

    const parseSpy = vi.spyOn(JSON, 'parse');
    try {
      expect(window.getPomodoroAverageMinutes()).toBe(25);
      expect(parseSpy.mock.calls.filter((call) => call[0] === raw).length).toBe(1);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('renderPomodoroStats parses the key exactly once and performs no writes', () => {
    loadPomodoroStats();
    const raw = JSON.stringify({ days: { [getToday()]: { sessions: 3, minutes: 75 } }, byDateTodos: {} });
    localStorage.setItem('pomodoroStats', raw);

    const parseSpy = vi.spyOn(JSON, 'parse');
    const setItemSpy = vi.spyOn(localStorage, 'setItem');
    try {
      renderPomodoroStats();
      const parses = parseSpy.mock.calls.filter((call) => call[0] === raw).length;
      expect(parses).toBe(1);
      expect(setItemSpy).not.toHaveBeenCalled();
    } finally {
      parseSpy.mockRestore();
      setItemSpy.mockRestore();
    }
  });

  it('getPomodoroTrend parses the key exactly once', () => {
    loadPomodoroStats();
    const raw = JSON.stringify({ days: { [getToday()]: { sessions: 2, minutes: 50 } }, byDateTodos: {} });
    localStorage.setItem('pomodoroStats', raw);

    const parseSpy = vi.spyOn(JSON, 'parse');
    try {
      expect(window.getPomodoroTrend()).toEqual({ deltaSessions: 2, deltaMinutes: 50, direction: 'up' });
      expect(parseSpy.mock.calls.filter((call) => call[0] === raw).length).toBe(1);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('repeated reads of unchanged data parse the key only once', () => {
    loadPomodoroStats();
    const raw = JSON.stringify({ days: { [getToday()]: { sessions: 2, minutes: 50 } }, byDateTodos: {} });
    localStorage.setItem('pomodoroStats', raw);

    const parseSpy = vi.spyOn(JSON, 'parse');
    try {
      const first = window.getPomodoroTrend();
      const second = window.getPomodoroTrend();
      expect(second).toEqual(first);
      expect(parseSpy.mock.calls.filter((call) => call[0] === raw).length).toBe(1);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('loadPomodoroStats returns a copy so caller edits do not poison the cache', async () => {
    const today = getToday();
    await savePomodoroStats({ days: { [today]: { sessions: 2, minutes: 50 } }, byDateTodos: {} });

    const first = loadPomodoroStats();
    first.days[today] = { sessions: 99, minutes: 999 };
    first.byDateTodos[today] = { hacked: 1 };

    const second = loadPomodoroStats();
    expect(second.days[today]).toEqual({ sessions: 2, minutes: 50 });
    expect(second.byDateTodos[today]).toBeUndefined();
  });
});

describe('Pomodoro stats retention', () => {
  it('recordPomodoroSession prunes days outside the window', async () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    const stale = isoDaysAgo(45);
    const kept = isoDaysAgo(29);
    await savePomodoroStats({
      days: {
        [stale]: { sessions: 5, minutes: 125 },
        [kept]: { sessions: 1, minutes: 25 }
      },
      byDateTodos: {
        [stale]: { 'stale-todo': 125 },
        [kept]: { 'kept-todo': 25 }
      }
    });

    await recordPomodoroSession({ minutes: 25, todoId: 'today-todo' });

    const stats = loadPomodoroStats();
    expect(stats.days[stale]).toBeUndefined();
    expect(stats.byDateTodos[stale]).toBeUndefined();
    expect(stats.days[kept]).toEqual({ sessions: 1, minutes: 25 });
    expect(stats.byDateTodos[kept]).toEqual({ 'kept-todo': 25 });
    expect(stats.days[getToday()]).toEqual({ sessions: 1, minutes: 25 });
    expect(stats.byDateTodos[getToday()]).toEqual({ 'today-todo': 25 });
  });

  it('keeps the days getPomodoroWeeklyBreakdown still reads', async () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    // The breakdown Sunday-aligns five weeks, reaching back at most 33 days.
    const oldest = isoDaysAgo(33);
    await savePomodoroStats({
      days: { [oldest]: { sessions: 1, minutes: 25 } },
      byDateTodos: { [oldest]: { 'old-todo': 25 } }
    });

    await recordPomodoroSession({ minutes: 25 });

    const stats = loadPomodoroStats();
    expect(stats.days[oldest]).toEqual({ sessions: 1, minutes: 25 });
    expect(stats.byDateTodos[oldest]).toEqual({ 'old-todo': 25 });
    expect(stats.days[isoDaysAgo(34)]).toBeUndefined();
  });
});

describe('Focus stats summary row (issue #1171)', () => {
  it('paints total, trend, best day, rolling average and minutes-by-todo', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    savePomodoroStats({
      days: { [getToday()]: { sessions: 2, minutes: 50 } },
      byDateTodos: { [getToday()]: { 'todo-1': 25, 'todo-2': 50 } }
    });
    window.loadTodos = () => [
      { id: 'todo-1', text: 'Write tests' },
      { id: 'todo-2', text: 'Review PR' }
    ];
    try {
      renderPomodoroStats();
      expect(document.getElementById('pomodoro-stats-total').textContent).toBe('50m / 2 sessions');
      // Today versus an empty yesterday: up by two sessions.
      expect(document.getElementById('pomodoro-stats-trend').textContent).toBe('↑ +2');
      expect(document.getElementById('pomodoro-stats-best-day').textContent).toBe(`${getToday()} (2)`);
      expect(document.getElementById('pomodoro-stats-rolling-avg').textContent).toBe('0.3');
      expect(document.getElementById('pomodoro-stats-by-todo').textContent).toBe('Review PR: 50m · Write tests: 25m');
    } finally {
      delete window.loadTodos;
    }
  });

  it('shows dashes and zeros when no focus data exists', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    renderPomodoroStats();
    expect(document.getElementById('pomodoro-stats-total').textContent).toBe('0m / 0 sessions');
    expect(document.getElementById('pomodoro-stats-trend').textContent).toBe('→ 0');
    expect(document.getElementById('pomodoro-stats-best-day').textContent).toBe('—');
    expect(document.getElementById('pomodoro-stats-rolling-avg').textContent).toBe('0');
    expect(document.getElementById('pomodoro-stats-by-todo').textContent).toBe('—');
  });

  it('degrades minutes-by-todo to a dash while todo.js is not loaded', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    delete window.loadTodos;
    savePomodoroStats({ days: {}, byDateTodos: { [getToday()]: { 'todo-1': 25 } } });
    renderPomodoroStats();
    expect(document.getElementById('pomodoro-stats-by-todo').textContent).toBe('—');
  });

  it('leaves tasks deleted since recording out of minutes-by-todo', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    savePomodoroStats({
      days: { [getToday()]: { sessions: 2, minutes: 50 } },
      byDateTodos: { [getToday()]: { 'todo-1': 25, 'deleted-todo-id': 25 } }
    });
    window.loadTodos = () => [{ id: 'todo-1', text: 'Write tests' }];
    try {
      renderPomodoroStats();
      expect(document.getElementById('pomodoro-stats-by-todo').textContent).toBe('Write tests: 25m');
      expect(document.getElementById('pomodoro-stats-by-todo').textContent).not.toContain('deleted-todo-id');
    } finally {
      delete window.loadTodos;
    }
  });

  it('repaints minutes-by-todo once bootstrap has finished loading todo.js', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    delete window.loadTodos;
    savePomodoroStats({ days: {}, byDateTodos: { [getToday()]: { 'todo-1': 25 } } });
    renderPomodoroStats();
    expect(document.getElementById('pomodoro-stats-by-todo').textContent).toBe('—');
    window.loadTodos = () => [{ id: 'todo-1', text: 'Write tests' }];
    try {
      window.dispatchEvent(new CustomEvent('bootstrapComplete'));
      expect(document.getElementById('pomodoro-stats-by-todo').textContent).toBe('Write tests: 25m');
    } finally {
      delete window.loadTodos;
    }
  });

  it('repaints the summary when the panel is reopened', () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    applyPomodoroStatsVisibility();
    savePomodoroStats({ days: { [getToday()]: { sessions: 1, minutes: 25 } }, byDateTodos: {} });
    renderPomodoroStats();
    expect(document.getElementById('pomodoro-stats-total').textContent).toBe('25m / 1 sessions');

    savePomodoroStats({ days: { [getToday()]: { sessions: 3, minutes: 75 } }, byDateTodos: {} });
    const panel = document.getElementById('pomodoro-stats-panel');
    panel.style.display = 'none';
    document.getElementById('pomodoro-stats-toggle').click();
    expect(panel.style.display).toBe('');
    expect(document.getElementById('pomodoro-stats-total').textContent).toBe('1h 15m / 3 sessions');
  });

  it('clearing stats resets the summary row', async () => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    savePomodoroStats({
      days: { [getToday()]: { sessions: 2, minutes: 50 } },
      byDateTodos: { [getToday()]: { 'todo-1': 25 } }
    });
    renderPomodoroStats();
    expect(document.getElementById('pomodoro-stats-total').textContent).toBe('50m / 2 sessions');
    await clearPomodoroStats();
    expect(document.getElementById('pomodoro-stats-total').textContent).toBe('0m / 0 sessions');
    expect(document.getElementById('pomodoro-stats-best-day').textContent).toBe('—');
  });
});

describe('Focus stats CSV export (issue #1171)', () => {
  it('exportPomodoroStatsCsv returns a header plus 30 day rows', () => {
    savePomodoroStats({
      days: {
        [getToday()]: { sessions: 2, minutes: 50 },
        [isoDaysAgo(1)]: { sessions: 1, minutes: 25 }
      },
      byDateTodos: {}
    });
    const lines = window.exportPomodoroStatsCsv().split('\n');
    expect(lines[0]).toBe('date,sessions,minutes');
    expect(lines).toHaveLength(31);
    expect(lines[lines.length - 1]).toBe(`${getToday()},2,50`);
    expect(lines[lines.length - 2]).toBe(`${isoDaysAgo(1)},1,25`);
  });

  it('the export button downloads the CSV with a dated filename', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    let capturedCsv = null;
    let capturedName = null;
    let capturedType = null;
    URL.createObjectURL = (blob) => {
      capturedType = blob.type;
      const reader = new FileReader();
      reader.onload = () => { capturedCsv = reader.result; };
      reader.readAsText(blob);
      return 'blob:mock-url';
    };
    URL.revokeObjectURL = () => {};
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      capturedName = this.download;
    });
    const toastSpy = vi.fn();
    window.showToast = toastSpy;
    // The export schedules URL.revokeObjectURL on a timer; fake only setTimeout
    // so the timer can be cleared before the URL mocks are restored.
    vi.useFakeTimers({ toFake: ['setTimeout'] });

    try {
      document.getElementById('pomodoro-stats-export').click();
      await vi.waitFor(() => expect(capturedCsv).not.toBeNull());
      const lines = capturedCsv.split('\n');
      expect(lines[0]).toBe('date,sessions,minutes');
      expect(lines).toHaveLength(31);
      expect(capturedName).toBe(`focus-stats-${getToday()}.csv`);
      expect(capturedType).toBe('text/csv');
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(toastSpy).toHaveBeenCalledWith('Focus stats download started.', 'success');
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
      clickSpy.mockRestore();
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      delete window.showToast;
      document.querySelectorAll('.toast-notification').forEach((el) => el.remove());
    }
  });
});

describe('Focus stats storage bridge write failures (issue #1239)', () => {
  const SAVE_ERROR_MESSAGE = 'Failed to save focus stats. Your last action was not saved.';
  let restoreStorageSet = null;
  let warnSpy = null;

  beforeEach(() => {
    localStorage.setItem('pomodoroStatsEnabled', 'true');
    window.showToast = vi.fn();
  });

  afterEach(async () => {
    // Drain any storageBridgeWriteError resync timers this test scheduled so
    // they cannot fire against the next test's reset DOM/storage state.
    await flushDeferredFailureSync();
    await flushDeferredFailureSync();
    if (restoreStorageSet) {
      restoreStorageSet();
      restoreStorageSet = null;
    }
    if (warnSpy) {
      warnSpy.mockRestore();
      warnSpy = null;
    }
    delete window.showToast;
  });

  function failWritesFor(key, mode) {
    restoreStorageSet = failStorageWritesFor(key, mode);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  }

  it('sync rejection of recordPomodoroSession reports failure and repaints the rolled-back stats', async () => {
    await savePomodoroStats({
      days: { [getToday()]: { sessions: 2, minutes: 50 } },
      byDateTodos: {}
    });
    renderPomodoroStats();
    const todayEl = document.getElementById('pomodoro-stats-today');
    expect(todayEl.textContent).toBe('2');
    failWritesFor('pomodoroStats', 'sync');

    const result = await recordPomodoroSession({ minutes: 25 });

    expect(result).toBe(false);
    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error');
    expect(loadPomodoroStats().days[getToday()]).toEqual({ sessions: 2, minutes: 50 });
    expect(todayEl.textContent).toBe('2');

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    // The resync listener must not double-toast once record already repainted.
    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(todayEl.textContent).toBe('2');
  });

  it('async rejection repaints the panel from the rolled-back store and reports it once', async () => {
    await savePomodoroStats({
      days: { [getToday()]: { sessions: 2, minutes: 50 } },
      byDateTodos: {}
    });
    renderPomodoroStats();
    const todayEl = document.getElementById('pomodoro-stats-today');
    expect(todayEl.textContent).toBe('2');
    failWritesFor('pomodoroStats', 'async');

    const resultPromise = recordPomodoroSession({ minutes: 25 });
    // The optimistic bridge cache shows the bumped count until the write settles.
    expect(loadPomodoroStats().days[getToday()]).toEqual({ sessions: 3, minutes: 75 });
    expect(todayEl.textContent).toBe('2');
    expect(window.showToast).not.toHaveBeenCalled();

    expect(await resultPromise).toBe(false);
    expect(loadPomodoroStats().days[getToday()]).toEqual({ sessions: 2, minutes: 50 });
    expect(todayEl.textContent).toBe('2');
    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error');

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(todayEl.textContent).toBe('2');
  });

  it('does not repaint an abandoned session when two records are rejected concurrently', async () => {
    await savePomodoroStats({
      days: { [getToday()]: { sessions: 2, minutes: 50 } },
      byDateTodos: {}
    });
    renderPomodoroStats();
    const todayEl = document.getElementById('pomodoro-stats-today');
    expect(todayEl.textContent).toBe('2');
    failWritesFor('pomodoroStats', 'async');

    // Both writes are rejected through the bridge. The older failure's rollback
    // is skipped while the newer write is pending, so the newer rollback would
    // otherwise restore the older, never-persisted count (#1239 review).
    const first = recordPomodoroSession({ minutes: 25 });
    const second = recordPomodoroSession({ minutes: 25 });
    expect(await first).toBe(false);
    expect(await second).toBe(false);

    expect(loadPomodoroStats().days[getToday()]).toEqual({ sessions: 2, minutes: 50 });
    expect(todayEl.textContent).toBe('2');
  });

  it('clearPomodoroStats reports a rejected clear instead of silently keeping the old stats', async () => {
    await savePomodoroStats({
      days: { [getToday()]: { sessions: 2, minutes: 50 } },
      byDateTodos: {}
    });
    renderPomodoroStats();
    const todayEl = document.getElementById('pomodoro-stats-today');
    expect(todayEl.textContent).toBe('2');
    failWritesFor('pomodoroStats', 'sync');

    const result = await clearPomodoroStats();

    expect(result).toBe(false);
    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error');
    expect(loadPomodoroStats().days[getToday()]).toEqual({ sessions: 2, minutes: 50 });
    expect(todayEl.textContent).toBe('2');

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(todayEl.textContent).toBe('2');
  });

  it.each([
    ['missing byDateTodos', JSON.stringify({ days: { [getToday()]: { sessions: 2, minutes: 50 } } })],
    ['invalid days', JSON.stringify({ days: null })]
  ])('repaint after a rejected write normalizes %s instead of crashing', async (_label, malformedRaw) => {
    localStorage.setItem('pomodoroStats', malformedRaw);
    const expected = loadPomodoroStats();
    const expectedToday = String(expected.days[getToday()] ? expected.days[getToday()].sessions : 0);
    renderPomodoroStats();
    const todayEl = document.getElementById('pomodoro-stats-today');
    expect(todayEl.textContent).toBe(expectedToday);
    failWritesFor('pomodoroStats', 'sync');

    const result = await recordPomodoroSession({ minutes: 25 });

    expect(result).toBe(false);
    expect(loadPomodoroStats()).toEqual(expected);
    expect(todayEl.textContent).toBe(expectedToday);
  });
});

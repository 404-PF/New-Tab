import { injectScript } from './helpers/inject-script.js';
import { failStorageWritesFor, flushDeferredFailureSync } from './helpers/storage-write-failures.js';

beforeAll(() => {
  injectScript('src/core/dom-ready.js');
  injectScript('src/core/utils.js');
  injectScript('src/core/toast.js');
  injectScript('src/features/todo-stats.js');
});

beforeEach(() => {
  localStorage.removeItem('todoStats');
  localStorage.removeItem('todoStatsEnabled');
});

function getToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getDateDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('Todo stats persistence', () => {
  it('loadTodoStats returns empty stats when localStorage is empty', () => {
    const stats = loadTodoStats();
    expect(stats).toEqual({ days: {}, currentStreak: 0, longestStreak: 0 });
  });

  it('saveTodoStats persists to localStorage', () => {
    const stats = { days: { [getToday()]: 3 }, currentStreak: 1, longestStreak: 1 };
    saveTodoStats(stats);
    const loaded = loadTodoStats();
    expect(loaded.days[getToday()]).toBe(3);
    expect(loaded.currentStreak).toBe(1);
    expect(loaded.longestStreak).toBe(1);
  });

  it('loadTodoStats handles corrupted data gracefully', () => {
    localStorage.setItem('todoStats', '{invalid json');
    const stats = loadTodoStats();
    expect(stats).toEqual({ days: {}, currentStreak: 0, longestStreak: 0 });
  });

  it('loadTodoStats handles non-object days gracefully', () => {
    localStorage.setItem('todoStats', JSON.stringify({ days: 'not-an-object' }));
    const stats = loadTodoStats();
    expect(stats).toEqual({ days: {}, currentStreak: 0, longestStreak: 0 });
  });
});

describe('Todo stats recording', () => {
  it('recordTodoCompletion increments today count', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    recordTodoCompletion();
    const stats = loadTodoStats();
    expect(stats.days[getToday()]).toBe(1);
  });

  it('recordTodoCompletion increments existing count', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    recordTodoCompletion();
    recordTodoCompletion();
    const stats = loadTodoStats();
    expect(stats.days[getToday()]).toBe(2);
  });

  it('recordTodoCompletion updates streaks', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    recordTodoCompletion();
    const stats = loadTodoStats();
    expect(stats.currentStreak).toBeGreaterThanOrEqual(1);
    expect(stats.longestStreak).toBeGreaterThanOrEqual(1);
  });
});

describe('Todo stats streak calculation', () => {
  it('calculates correct streak for consecutive days', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    const today = getToday();
    const yesterday = getDateDaysAgo(1);
    const stats = {
      days: { [today]: 1, [yesterday]: 1 },
      currentStreak: 0,
      longestStreak: 0
    };
    saveTodoStats(stats);
    recordTodoCompletion();
    const loaded = loadTodoStats();
    expect(loaded.currentStreak).toBe(2);
  });

  it('breaks streak when a day is missing', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    const today = getToday();
    const twoDaysAgo = getDateDaysAgo(2);
    const stats = {
      days: { [today]: 1, [twoDaysAgo]: 1 },
      currentStreak: 0,
      longestStreak: 0
    };
    saveTodoStats(stats);
    // Trigger recalculation by recording a completion
    recordTodoCompletion();
    const loaded = loadTodoStats();
    expect(loaded.currentStreak).toBe(1);
  });

  it('tracks longest streak correctly', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    const today = getToday();
    const d1 = getDateDaysAgo(1);
    const d2 = getDateDaysAgo(2);
    const d3 = getDateDaysAgo(3);
    const d4 = getDateDaysAgo(4);
    const stats = {
      days: { [today]: 1, [d1]: 1, [d2]: 1, [d3]: 1, [d4]: 1 },
      currentStreak: 0,
      longestStreak: 0
    };
    saveTodoStats(stats);
    // Trigger recalculation by recording a completion
    recordTodoCompletion();
    const loaded = loadTodoStats();
    expect(loaded.longestStreak).toBe(5);
    expect(loaded.currentStreak).toBe(5);
  });
});

describe('Todo stats weekly count', () => {
  it('getCompletedThisWeek returns 0 when no stats exist', () => {
    const count = getCompletedThisWeek();
    expect(count).toBe(0);
  });

  it('records multiple completions on same day', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    recordTodoCompletion();
    recordTodoCompletion();
    recordTodoCompletion();
    const count = getCompletedThisWeek();
    expect(count).toBe(3);
  });
});

describe('Todo stats clear', () => {
  it('clearTodoStats resets all data', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    recordTodoCompletion();
    recordTodoCompletion();
    clearTodoStats();
    const stats = loadTodoStats();
    expect(stats).toEqual({ days: {}, currentStreak: 0, longestStreak: 0 });
  });
});

describe('Todo stats heatmap', () => {
  it('renders heatmap cells when panel is visible', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    applyTodoStatsVisibility();
    renderTodoStats();
    const heatmap = document.getElementById('todo-stats-heatmap');
    expect(heatmap).toBeTruthy();
    expect(heatmap.children.length).toBe(30);
  });

  it('heatmap cells have level attributes', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    applyTodoStatsVisibility();
    renderTodoStats();
    const cells = document.querySelectorAll('.heatmap-cell');
    cells.forEach(cell => {
      expect(cell.dataset.level).toBeDefined();
    });
  });
});

describe('Todo stats visibility', () => {
  it('panel is hidden when stats are disabled', () => {
    localStorage.setItem('todoStatsEnabled', 'false');
    applyTodoStatsVisibility();
    const panel = document.getElementById('todo-stats-panel');
    expect(panel.style.display).toBe('none');
  });

  it('panel is visible when stats are enabled', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    applyTodoStatsVisibility();
    const panel = document.getElementById('todo-stats-panel');
    expect(panel.style.display).not.toBe('none');
  });

  it('toggle button is hidden when stats are disabled', () => {
    localStorage.setItem('todoStatsEnabled', 'false');
    applyTodoStatsVisibility();
    const toggle = document.getElementById('todo-stats-toggle');
    expect(toggle.style.display).toBe('none');
  });

  it('toggle button is visible when stats are enabled', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    applyTodoStatsVisibility();
    const toggle = document.getElementById('todo-stats-toggle');
    expect(toggle.style.display).not.toBe('none');
  });
});

describe('Todo stats setting', () => {
  it('loadTodoStatsEnabled returns false by default', () => {
    expect(loadTodoStatsEnabled()).toBe(false);
  });

  it('loadTodoStatsEnabled reads localStorage', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    expect(loadTodoStatsEnabled()).toBe(true);
  });

  it('loadTodoStatsEnabled returns false for non-true values', () => {
    localStorage.setItem('todoStatsEnabled', 'false');
    expect(loadTodoStatsEnabled()).toBe(false);
  });
});

describe('Todo completion event', () => {
  it('records completion when todoCompleted event is dispatched', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    const initialCount = getCompletedToday();
    window.dispatchEvent(new CustomEvent('todoCompleted', { detail: { id: 'test-id' } }));
    const updatedCount = getCompletedToday();
    expect(updatedCount).toBe(initialCount + 1);
  });

  it('does not double-count the same todo completed twice in a day', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    window.dispatchEvent(new CustomEvent('todoCompleted', { detail: { id: 'dup-id' } }));
    window.dispatchEvent(new CustomEvent('todoCompleted', { detail: { id: 'dup-id' } }));
    expect(getCompletedToday()).toBe(1);
  });
});

describe('Todo stats render performance', () => {
  it('renderTodoStats parses todoStats exactly once and performs no writes', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    // Sync the module parse cache with the (empty) store so the render is cold.
    loadTodoStats();
    const raw = JSON.stringify({
      days: { [getToday()]: 2, [getDateDaysAgo(1)]: 1 },
      currentStreak: 0,
      longestStreak: 0
    });
    localStorage.setItem('todoStats', raw);

    const parseSpy = vi.spyOn(JSON, 'parse');
    const setItemSpy = vi.spyOn(localStorage, 'setItem');
    try {
      renderTodoStats();
      const todoParses = parseSpy.mock.calls.filter((call) => call[0] === raw).length;
      expect(todoParses).toBe(1);
      expect(setItemSpy).not.toHaveBeenCalled();
    } finally {
      parseSpy.mockRestore();
      setItemSpy.mockRestore();
    }
  });
});

describe('Todo stats retention', () => {
  it('recordTodoCompletion prunes days outside the retention window', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    const stale = getDateDaysAgo(120);
    const kept = getDateDaysAgo(50);
    saveTodoStats({ days: { [stale]: 4, [kept]: 2 }, currentStreak: 0, longestStreak: 0 });
    recordTodoCompletion();
    const stats = loadTodoStats();
    expect(stats.days[stale]).toBeUndefined();
    expect(stats.days[kept]).toBe(2);
    expect(stats.days[getToday()]).toBe(1);
  });

  it('keeps an active streak longer than the retention window intact', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    const days = {};
    for (let i = 1; i <= 100; i++) days[getDateDaysAgo(i)] = 1;
    saveTodoStats({ days, currentStreak: 0, longestStreak: 0 });
    recordTodoCompletion();
    const stats = loadTodoStats();
    expect(stats.currentStreak).toBe(101);
    expect(stats.longestStreak).toBe(101);
    expect(Object.keys(stats.days).length).toBe(101);
  });

  it('falls back to the computed streak when the stored longestStreak is malformed', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    saveTodoStats({ days: { [getToday()]: 1 }, currentStreak: 0, longestStreak: 'unknown' });
    recordTodoCompletion();
    const stats = loadTodoStats();
    expect(stats.longestStreak).toBe(1);
    expect(Number.isFinite(stats.longestStreak)).toBe(true);
  });
});

describe('Todo stats summary row (issue #1225)', () => {
  it('paints total, trend, best day and rolling average', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    saveTodoStats({
      days: { [getToday()]: 3, [getDateDaysAgo(1)]: 1 },
      currentStreak: 0,
      longestStreak: 0
    });
    renderTodoStats();
    expect(document.getElementById('todo-stats-total').textContent).toBe('4');
    // Today versus yesterday's single completion: up by two.
    expect(document.getElementById('todo-stats-trend').textContent).toBe('↑ +2');
    expect(document.getElementById('todo-stats-best-day').textContent).toBe(`${getToday()} (3)`);
    expect(document.getElementById('todo-stats-rolling-avg').textContent).toBe('0.6');
  });

  it('shows dashes and zeros when no todo data exists', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    renderTodoStats();
    expect(document.getElementById('todo-stats-total').textContent).toBe('0');
    expect(document.getElementById('todo-stats-trend').textContent).toBe('→ 0');
    expect(document.getElementById('todo-stats-best-day').textContent).toBe('—');
    expect(document.getElementById('todo-stats-rolling-avg').textContent).toBe('0');
  });

  it('reports a down trend when today has fewer completions', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    saveTodoStats({
      days: { [getToday()]: 1, [getDateDaysAgo(1)]: 4 },
      currentStreak: 0,
      longestStreak: 0
    });
    renderTodoStats();
    expect(document.getElementById('todo-stats-trend').textContent).toBe('↓ -3');
    expect(document.getElementById('todo-stats-best-day').textContent).toBe(`${getDateDaysAgo(1)} (4)`);
  });

  it('clearing stats resets the summary row', () => {
    localStorage.setItem('todoStatsEnabled', 'true');
    saveTodoStats({
      days: { [getToday()]: 2 },
      currentStreak: 0,
      longestStreak: 0
    });
    renderTodoStats();
    expect(document.getElementById('todo-stats-total').textContent).toBe('2');
    clearTodoStats();
    expect(document.getElementById('todo-stats-total').textContent).toBe('0');
    expect(document.getElementById('todo-stats-best-day').textContent).toBe('—');
    expect(document.getElementById('todo-stats-trend').textContent).toBe('→ 0');
  });

  it('exposes the summary helpers on window', () => {
    saveTodoStats({
      days: { [getToday()]: 3, [getDateDaysAgo(1)]: 1 },
      currentStreak: 0,
      longestStreak: 0
    });
    expect(window.getTodoStatsTotal()).toBe(4);
    expect(window.getTodoStatsTrend()).toEqual({ deltaCompletions: 2, direction: 'up' });
    expect(window.getTodoStatsBestDay()).toEqual({ date: getToday(), count: 3 });
    expect(window.getTodoStatsRollingAverage(7)).toBe(0.6);
  });
});

describe('Todo stats CSV export (issue #1225)', () => {
  it('exportTodoStatsCsv returns a header plus 30 day rows', () => {
    saveTodoStats({
      days: { [getToday()]: 2, [getDateDaysAgo(1)]: 1 },
      currentStreak: 0,
      longestStreak: 0
    });
    const lines = window.exportTodoStatsCsv().split('\n');
    expect(lines[0]).toBe('date,count');
    expect(lines).toHaveLength(31);
    expect(lines[lines.length - 1]).toBe(`${getToday()},2`);
    expect(lines[lines.length - 2]).toBe(`${getDateDaysAgo(1)},1`);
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
      document.getElementById('todo-stats-export').click();
      await vi.waitFor(() => expect(capturedCsv).not.toBeNull());
      const lines = capturedCsv.split('\n');
      expect(lines[0]).toBe('date,count');
      expect(lines).toHaveLength(31);
      expect(capturedName).toBe(`todo-stats-${getToday()}.csv`);
      expect(capturedType).toBe('text/csv');
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(toastSpy).toHaveBeenCalledWith('Todo stats download started.', 'success');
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

describe('Todo stats storage bridge write failures', () => {
  const SAVE_ERROR_MESSAGE = 'Failed to save todo changes. Your last action was not saved.';
  let restoreStorageSet = null;
  let warnSpy = null;

  beforeEach(() => {
    localStorage.setItem('todoStatsEnabled', 'true');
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

  it('sync rejection of recordTodoCompletion reports failure and does not leave a bumped count', async () => {
    saveTodoStats({ days: { [getToday()]: 1 }, currentStreak: 1, longestStreak: 1 });
    failWritesFor('todoStats', 'sync');

    recordTodoCompletion();

    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error');
    expect(loadTodoStats().days[getToday()]).toBe(1);
    expect(document.getElementById('todo-stats-today').textContent).toBe('1');

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(document.getElementById('todo-stats-today').textContent).toBe('1');
  });

  it('async rejection repaints the panel from the rolled-back store and reports it', async () => {
    saveTodoStats({ days: { [getToday()]: 1 }, currentStreak: 1, longestStreak: 1 });
    failWritesFor('todoStats', 'async');

    recordTodoCompletion();
    expect(loadTodoStats().days[getToday()]).toBe(2);
    expect(document.getElementById('todo-stats-today').textContent).toBe('2');
    expect(window.showToast).not.toHaveBeenCalled();

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    expect(loadTodoStats().days[getToday()]).toBe(1);
    expect(document.getElementById('todo-stats-today').textContent).toBe('1');
    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error');
  });

  it('clearTodoStats reports a rejected clear instead of silently restoring the old stats', async () => {
    saveTodoStats({ days: { [getToday()]: 3 }, currentStreak: 1, longestStreak: 1 });
    failWritesFor('todoStats', 'sync');

    clearTodoStats();

    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error');
    expect(loadTodoStats().days[getToday()]).toBe(3);
    expect(document.getElementById('todo-stats-today').textContent).toBe('3');

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(document.getElementById('todo-stats-today').textContent).toBe('3');
  });
});

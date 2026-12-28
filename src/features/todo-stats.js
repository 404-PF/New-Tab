// src/features/todo-stats.js - Daily focus stats dashboard

(function () {
  'use strict';

  const STORAGE_KEY = 'todoStats';
  const HEATMAP_DAYS = 30;
  const { recordDayCompletion, recalculateStreaks, pruneOldDays } = window.TodoStatsCore;

  // Raw-string-keyed parse cache, mirroring games/game-registry.js: repeat
  // reads of unchanged data return the cached object instead of re-parsing.
  // Invalidated on every write path (see saveStats).
  let statsCacheRaw;
  let statsCache = null;

  function emptyStats() {
    return { days: {}, currentStreak: 0, longestStreak: 0 };
  }

  const formatDate = window.formatLocalDateISO;

  function getToday() {
    return formatDate(new Date());
  }

  function loadStats() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      console.warn('Failed to load todo stats:', e);
      statsCacheRaw = undefined;
      statsCache = emptyStats();
      return statsCache;
    }
    if (raw === statsCacheRaw && statsCache !== null) return statsCache;
    statsCacheRaw = raw;
    if (!raw) {
      statsCache = emptyStats();
      return statsCache;
    }
    try {
      const parsed = JSON.parse(raw);
      statsCache = (parsed && typeof parsed.days === 'object' && parsed.days !== null && !Array.isArray(parsed.days))
        ? parsed
        : emptyStats();
    } catch (e) {
      console.warn('Failed to load todo stats:', e);
      statsCache = emptyStats();
    }
    return statsCache;
  }

  function saveStats(stats) {
    // Invalidate first so a failed write cannot serve a mutated cache.
    statsCacheRaw = undefined;
    statsCache = null;
    try {
      return localStorage.setItem(STORAGE_KEY, JSON.stringify(stats)) !== false; // NOSONAR - the storage bridge may return false while native Storage#setItem returns void.
    } catch (e) {
      console.warn('Failed to save todo stats:', e);
      return false;
    }
  }

  function showStatsSaveError() {
    const fallback = 'Failed to save todo changes. Your last action was not saved.';
    const message = typeof window.translate === 'function' ? window.translate('todoSaveError', fallback) : fallback;
    window.notifyToast(message, 'error', 'todo-stats');
  }

  function recordCompletion(event) {
    if (!isStatsEnabled()) return;
    const stats = loadStats();
    const now = new Date();

    // Deduplicate per-todo so re-checking the same todo on the same day does
    // not inflate the daily/weekly counts or the heatmap.
    const id = event && event.detail && event.detail.id;
    if (!recordDayCompletion(stats, id, now)) {
      renderStats();
      return;
    }

    recalculateStreaks(stats, now);
    pruneOldDays(stats, now);
    const saved = saveStats(stats);
    renderStats();
    if (!saved) showStatsSaveError();
  }

  function getCompletedToday(stats) {
    const data = stats || loadStats();
    return data.days[getToday()] || 0;
  }

  function getCompletedThisWeek(stats) {
    const data = stats || loadStats();
    let count = 0;
    const d = new Date();
    const dayOfWeek = d.getDay();
    d.setDate(d.getDate() - dayOfWeek);
    for (let i = 0; i <= dayOfWeek; i++) {
      const dateStr = window.formatLocalDateISO(d);
      count += data.days[dateStr] || 0;
      d.setDate(d.getDate() + 1);
    }
    return count;
  }

  function getHeatmapData(stats) {
    const data = stats || loadStats();
    const rows = [];
    const d = new Date();
    d.setDate(d.getDate() - (HEATMAP_DAYS - 1));
    for (let i = 0; i < HEATMAP_DAYS; i++) {
      const dateStr = window.formatLocalDateISO(d);
      rows.push({ date: dateStr, count: data.days[dateStr] || 0 });
      d.setDate(d.getDate() + 1);
    }
    return rows;
  }

  function getMaxHeatmapCount(stats) {
    const data = getHeatmapData(stats);
    let max = 0;
    for (const entry of data) {
      if (entry.count > max) max = entry.count;
    }
    return max;
  }

  function getHeatLevel(count, maxCount) {
    if (count === 0) return 0;
    if (maxCount <= 1) return 1;
    const ratio = count / maxCount;
    if (ratio <= 0.33) return 1;
    if (ratio <= 0.66) return 2;
    return 3;
  }

  // Summary helpers over the 30-day heatmap window (issue #1225). Day values
  // are plain completion counts, unlike pomodoro's {sessions, minutes} rows.
  function getTodoStatsTotal(stats) {
    const rows = getHeatmapData(stats);
    let total = 0;
    for (const row of rows) total += row.count;
    return total;
  }

  function getTodoStatsTrend(stats) {
    const data = stats || loadStats();
    const today = data.days[getToday()] || 0;
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const delta = today - (data.days[formatDate(yesterday)] || 0);
    const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
    return { deltaCompletions: delta, direction: direction };
  }

  // Compact day-over-day trend for the summary card: arrow plus signed
  // completion delta (e.g. "↑ +2"), language-neutral so no translation is
  // needed. Mirrors pomodoro-stats.js formatTrend.
  function formatTodoStatsTrend(trend) {
    const arrow = trend.direction === 'up' ? '↑' : trend.direction === 'down' ? '↓' : '→';
    const delta = trend.deltaCompletions;
    return arrow + ' ' + (delta > 0 ? '+' + delta : String(delta));
  }

  function getTodoStatsBestDay(stats) {
    const rows = getHeatmapData(stats);
    let best = null;
    for (const row of rows) {
      if (!best || row.count > best.count) best = row;
    }
    return best;
  }

  function formatTodoStatsBestDay(stats) {
    const best = getTodoStatsBestDay(stats);
    return best && best.count > 0 ? best.date + ' (' + best.count + ')' : '—';
  }

  function getTodoStatsRollingAverage(windowDays, stats) {
    const n = Number.isInteger(windowDays) && windowDays > 0 ? Math.min(windowDays, HEATMAP_DAYS) : 7;
    const rows = getHeatmapData(stats);
    const slice = rows.slice(rows.length - n);
    let total = 0;
    for (const row of slice) total += row.count;
    return Math.round((total / n) * 10) / 10;
  }

  function renderHeatmap(stats) {
    const container = document.getElementById('todo-stats-heatmap');
    if (!container) return;

    container.innerHTML = '';
    const data = getHeatmapData(stats);
    const maxCount = getMaxHeatmapCount(stats);

    for (const entry of data) {
      const cell = document.createElement('div');
      cell.className = 'heatmap-cell';
      cell.dataset.level = String(getHeatLevel(entry.count, maxCount));
      const titleTemplate = (window.i18n && typeof window.i18n.t === 'function')
        ? window.i18n.t('heatmapCellTitle')
        : '$1$: $2$ completed';
      cell.title = titleTemplate.replace('$1$', entry.date).replace('$2$', String(entry.count));
      container.appendChild(cell);
    }
  }

  // Summary row below the heatmap: 30-day total, day-over-day trend, best
  // day and 7-day average completions per day (issue #1225).
  // Single source of truth for every stats-panel value: [elementId, text].
  function getStatsPanelEntries(stats) {
    return [
      ['todo-stats-today', String(getCompletedToday(stats))],
      ['todo-stats-week', String(getCompletedThisWeek(stats))],
      ['todo-stats-current-streak', String(stats.currentStreak)],
      ['todo-stats-longest-streak', String(stats.longestStreak)],
      ['todo-stats-total', String(getTodoStatsTotal(stats))],
      ['todo-stats-trend', formatTodoStatsTrend(getTodoStatsTrend(stats))],
      ['todo-stats-best-day', formatTodoStatsBestDay(stats)],
      ['todo-stats-rolling-avg', String(getTodoStatsRollingAverage(7, stats))]
    ];
  }

  function paintStatsPanel(stats) {
    const data = stats || loadStats();
    for (const [id, text] of getStatsPanelEntries(data)) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
  }

  function renderStats() {
    if (!isStatsEnabled()) return;

    const stats = loadStats();
    // Read-only render: recalculate in memory for display, never persist here.
    recalculateStreaks(stats, new Date());

    renderHeatmap(stats);
    paintStatsPanel(stats);
  }

  function loadTodoStatsEnabled() {
    return window.readOptInFlag('todoStatsEnabled');
  }

  function isStatsEnabled() {
    return loadTodoStatsEnabled();
  }

  function applyStatsVisibility() {
    const panel = document.getElementById('todo-stats-panel');
    const toggle = document.getElementById('todo-stats-toggle');
    const enabled = isStatsEnabled();
    if (panel) panel.style.display = enabled ? '' : 'none';
    if (toggle) toggle.style.display = enabled ? '' : 'none';
    if (enabled) renderStats();
  }

  function clearStats() {
    const saved = saveStats({ days: {}, currentStreak: 0, longestStreak: 0 });
    renderStats();
    if (!saved) showStatsSaveError();
  }

  // Download the 30-day window (the same rows as the heatmap) as a
  // date,count CSV file. Follows the Blob/anchor pattern from
  // pomodoro-stats.js (issue #1225).
  function exportTodoStatsCsv() {
    const rows = getHeatmapData();
    const lines = ['date,count'];
    for (const row of rows) lines.push(row.date + ',' + row.count);
    return lines.join('\n');
  }

  function exportCsv() {
    window.downloadTextFile('todo-stats-' + getToday() + '.csv', exportTodoStatsCsv(), 'text/csv');
    const raw = window.i18n && typeof window.i18n.t === 'function'
      ? window.i18n.t('todoStatsExportSuccess')
      : null;
    window.notifyToast(raw && raw !== 'todoStatsExportSuccess' ? raw : 'Todo stats download started.', 'success');
  }

  // A synchronous bridge failure both dispatches storageBridgeWriteError and
  // makes setItem return false, so the save caller has already repainted from
  // the rolled-back store and toasted. Only an async rejection (setItem
  // returned true) leaves the panel showing the rejected value, so compare
  // before repainting and notify just for that — same pattern as todo.js.
  function statsPanelDesynced() {
    if (!isStatsEnabled()) return false;
    const stats = loadStats();
    recalculateStreaks(stats, new Date());
    return window.panelTextDesynced(getStatsPanelEntries(stats));
  }

  window.observeStatsResync({
    key: STORAGE_KEY,
    isDesynced: statsPanelDesynced,
    repaint: renderStats,
    showError: showStatsSaveError
  });

  function initTodoStats() {
    applyStatsVisibility();

    const toggle = document.getElementById('todo-stats-toggle');
    if (toggle) {
      toggle.addEventListener('click', () => {
        const panel = document.getElementById('todo-stats-panel');
        if (panel) {
          const isVisible = panel.style.display !== 'none';
          panel.style.display = isVisible ? 'none' : '';
          toggle.classList.toggle('active', !isVisible);
        }
      });
    }

    const clearBtn = document.getElementById('todo-stats-clear');
    if (clearBtn) {
      clearBtn.addEventListener('click', clearStats);
    }

    const exportBtn = document.getElementById('todo-stats-export');
    if (exportBtn) {
      exportBtn.addEventListener('click', exportCsv);
    }

    window.addEventListener('todoCompleted', recordCompletion);
  }

  window.onDomReady(initTodoStats);

  window.loadTodoStats = loadStats;
  window.saveTodoStats = saveStats;
  window.recordTodoCompletion = recordCompletion;
  window.clearTodoStats = clearStats;
  window.applyTodoStatsVisibility = applyStatsVisibility;
  window.renderTodoStats = renderStats;
  window.loadTodoStatsEnabled = loadTodoStatsEnabled;
  window.getCompletedToday = getCompletedToday;
  window.getCompletedThisWeek = getCompletedThisWeek;
  window.getTodoStatsTotal = getTodoStatsTotal;
  window.getTodoStatsTrend = getTodoStatsTrend;
  window.getTodoStatsBestDay = getTodoStatsBestDay;
  window.getTodoStatsRollingAverage = getTodoStatsRollingAverage;
  window.exportTodoStatsCsv = exportTodoStatsCsv;

})();

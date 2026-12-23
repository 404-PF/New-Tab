// src/core/todo-stats-core.js - Completion, streak, and retention math shared by todo-stats.js and the service worker.
// Classic script: loaded via a <script> tag in the page and via importScripts in the worker.

(function (root) {
  'use strict';

  const TODO_STATS_RETENTION_DAYS = 90;

  function localDateISO(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  // Counts one completion for today. Returns false when todoId is already
  // counted today (so the caller can skip saving); otherwise mutates stats.
  // Falsy IDs are only deduplicated when dedupeEmptyId is set (the worker's
  // historical behavior); the page keeps counting them every time.
  function recordDayCompletion(stats, todoId, now, dedupeEmptyId = false) {
    const today = localDateISO(now);
    if (todoId || dedupeEmptyId) {
      const todaysIds = stats.completedIds && Array.isArray(stats.completedIds[today])
        ? stats.completedIds[today]
        : [];
      stats.completedIds = { [today]: todaysIds };
      if (todaysIds.includes(todoId)) return false;
      todaysIds.push(todoId);
    }
    stats.days[today] = (stats.days[today] || 0) + 1;
    return true;
  }

  function isNextDay(prevDate, dateStr) {
    const [py, pm, pd] = prevDate.split('-').map(Number);
    const [cy, cm, cd] = dateStr.split('-').map(Number);
    return new Date(py, pm - 1, pd + 1).getTime() === new Date(cy, cm - 1, cd).getTime();
  }

  function recalculateStreaks(stats, now) {
    const allDates = new Set(Object.keys(stats.days));

    let longest = 0;
    let run = 0;
    let prevDate = null;
    Object.keys(stats.days).sort((a, b) => a.localeCompare(b)).forEach((dateStr) => {
      if (!(stats.days[dateStr] > 0)) {
        run = 0;
        prevDate = null;
        return;
      }
      run = prevDate !== null && isNextDay(prevDate, dateStr) ? run + 1 : 1;
      if (run > longest) longest = run;
      prevDate = dateStr;
    });

    let current = 0;
    const d = new Date(now);
    const todayStr = localDateISO(d);

    // Grace period: if today has no completions, start checking from yesterday.
    if (!allDates.has(todayStr) || stats.days[todayStr] === 0) {
      d.setDate(d.getDate() - 1);
    }

    while (allDates.has(localDateISO(d)) && stats.days[localDateISO(d)] > 0) {
      current++;
      d.setDate(d.getDate() - 1);
    }

    // Keep the best streak ever observed: pruned history can no longer prove
    // a longest streak that ran longer than the retention window.
    stats.currentStreak = current;
    stats.longestStreak = Math.max(longest, Number.isFinite(stats.longestStreak) ? stats.longestStreak : 0);
  }

  // Drop days outside the retention window so the key cannot grow forever.
  // An active streak longer than the window keeps its own days so the current
  // streak walk never breaks mid-streak.
  function pruneOldDays(stats, now) {
    const retentionDate = new Date(now);
    retentionDate.setDate(retentionDate.getDate() - (TODO_STATS_RETENTION_DAYS - 1));
    let cutoff = localDateISO(retentionDate);
    const streakDate = new Date(now);
    streakDate.setDate(streakDate.getDate() - (stats.currentStreak || 0));
    const streakCutoff = localDateISO(streakDate);
    if (streakCutoff < cutoff) cutoff = streakCutoff;
    Object.keys(stats.days).forEach((dateStr) => {
      if (dateStr < cutoff) delete stats.days[dateStr];
    });
  }

  root.TodoStatsCore = Object.freeze({
    TODO_STATS_RETENTION_DAYS,
    localDateISO,
    recordDayCompletion,
    recalculateStreaks,
    pruneOldDays
  });
})(globalThis);

// src/core/recurrence.js - Recurrence step math shared by todo.js and the service worker.
// Classic script: loaded via a <script> tag in the page and via importScripts in the worker.

(function (root) {
  'use strict';

  const RECURRENCE_VALUES = ['daily', 'weekly', 'monthly'];

  function isValidRecurrenceAnchorDay(value) {
    return Number.isInteger(value) && value >= 1 && value <= 31;
  }

  // Move to the 1st before shifting months: a plain setMonth on Jan 31 rolls
  // into March. Then clamp the anchor day to the target month's length.
  function shiftMonthClamped(date, delta, anchorDay = date.getDate()) {
    date.setDate(1);
    date.setMonth(date.getMonth() + delta);
    const lastDayOfTargetMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(anchorDay, lastDayOfTargetMonth));
    return date;
  }

  // False when `date` rolled over (e.g. new Date(2026, 1, 31) lands in March).
  function isSameCalendarDate(date, year, month, day) {
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  }

  // Advances `date` in place by one recurrence step. Unknown values are a no-op.
  function stepRecurrence(date, recurrence, anchorDay) {
    if (recurrence === 'daily') {
      date.setDate(date.getDate() + 1);
    } else if (recurrence === 'weekly') {
      date.setDate(date.getDate() + 7);
    } else if (recurrence === 'monthly') {
      shiftMonthClamped(date, 1, anchorDay);
    }
    return date;
  }

  root.TodoRecurrence = Object.freeze({
    RECURRENCE_VALUES,
    isValidRecurrenceAnchorDay,
    isSameCalendarDate,
    shiftMonthClamped,
    stepRecurrence
  });
})(globalThis);

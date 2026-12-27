import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

// Issue #1856: the todo list is a grid tile and its settings live in the
// Settings dialog. todo-settings.js owns the settings handlers and re-places
// the tile when todoEnabled changes.

beforeAll(() => {
  // DOM stubs setup.js does not pre-create.
  const leadTimeOption = document.createElement('div');
  leadTimeOption.id = 'todo-reminder-lead-time-option';
  document.body.appendChild(leadTimeOption);

  // Options must exist before todo-settings.js applies lead-time values.
  const leadTimeSelect = document.getElementById('todo-reminder-lead-time');
  [0, 5, 15, 30, 60, 1440].forEach((value) => {
    const option = document.createElement('option');
    option.value = String(value);
    leadTimeSelect.appendChild(option);
  });

  injectScript('src/core/utils.js');
  injectScript('src/features/todo-settings.js');
});

beforeEach(() => {
  ['todoEnabled', 'todoReminderEnabled', 'todoReminderLeadTime', 'todoStatsEnabled']
    .forEach((key) => localStorage.removeItem(key));

  document.getElementById('todo-enabled-setting').checked = false;
  document.getElementById('todo-reminder-enabled-setting').checked = false;
  document.getElementById('todo-stats-enabled-setting').checked = false;
  document.getElementById('todo-reminder-lead-time-option').style.display = '';
});

describe('todo settings in the Settings dialog', () => {
  it('re-places the grid tile when the todo-enabled checkbox changes', () => {
    window.applyGridPlacement = vi.fn();
    window.persistFeatureToggle = vi.fn((key, value) => localStorage.setItem(key, String(value)) !== false);

    try {
      const checkbox = document.getElementById('todo-enabled-setting');
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change'));

      expect(window.persistFeatureToggle).toHaveBeenCalledWith('todoEnabled', true);
      expect(window.loadTodoEnabled()).toBe(true);
      expect(window.applyGridPlacement).toHaveBeenCalled();
    } finally {
      delete window.applyGridPlacement;
      delete window.persistFeatureToggle;
    }
  });

  it('todo-enabled checkbox reports an error and keeps the old value when the write fails', () => {
    window.showFeatureToggleSaveError = vi.fn();
    window.persistFeatureToggle = vi.fn(() => false);
    localStorage.setItem('todoEnabled', 'false');

    try {
      const checkbox = document.getElementById('todo-enabled-setting');
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change'));

      expect(window.showFeatureToggleSaveError).toHaveBeenCalled();
      expect(window.loadTodoEnabled()).toBe(false);
    } finally {
      delete window.persistFeatureToggle;
      delete window.showFeatureToggleSaveError;
    }
  });

  it('reminder-enabled checkbox persists, toggles the lead-time option, and reschedules', () => {
    window.scheduleTodoReminderCheck = vi.fn();

    try {
      const checkbox = document.getElementById('todo-reminder-enabled-setting');
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change'));

      expect(localStorage.getItem('todoReminderEnabled')).toBe('true');
      expect(document.getElementById('todo-reminder-lead-time-option').style.display).toBe('');
      expect(window.scheduleTodoReminderCheck).toHaveBeenCalledWith(null, true);

      window.scheduleTodoReminderCheck.mockClear();
      checkbox.checked = false;
      checkbox.dispatchEvent(new Event('change'));

      expect(localStorage.getItem('todoReminderEnabled')).toBe('false');
      expect(document.getElementById('todo-reminder-lead-time-option').style.display).toBe('none');
      expect(window.scheduleTodoReminderCheck).toHaveBeenCalledWith(null, false);
    } finally {
      delete window.scheduleTodoReminderCheck;
    }
  });

  it('lead-time select persists and reschedules the reminder check', () => {
    window.scheduleTodoReminderCheck = vi.fn();

    try {
      const select = document.getElementById('todo-reminder-lead-time');
      select.value = '15';
      select.dispatchEvent(new Event('change'));

      expect(localStorage.getItem('todoReminderLeadTime')).toBe('15');
      expect(window.scheduleTodoReminderCheck).toHaveBeenCalled();
    } finally {
      delete window.scheduleTodoReminderCheck;
    }
  });

  it('stats checkbox persists and refreshes the stats visibility', () => {
    window.applyTodoStatsVisibility = vi.fn();

    try {
      const checkbox = document.getElementById('todo-stats-enabled-setting');
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change'));

      expect(localStorage.getItem('todoStatsEnabled')).toBe('true');
      expect(window.applyTodoStatsVisibility).toHaveBeenCalled();
    } finally {
      delete window.applyTodoStatsVisibility;
    }
  });

  it('applyTodoAppSettings syncs every todo control from storage', () => {
    localStorage.setItem('todoReminderEnabled', 'true');
    localStorage.setItem('todoReminderLeadTime', '60');
    localStorage.setItem('todoStatsEnabled', 'true');
    window.applyTodoStatsVisibility = vi.fn();

    try {
      window.applyTodoAppSettings();

      expect(document.getElementById('todo-enabled-setting').checked).toBe(true);
      expect(document.getElementById('todo-reminder-enabled-setting').checked).toBe(true);
      expect(document.getElementById('todo-reminder-lead-time').value).toBe('60');
      expect(document.getElementById('todo-reminder-lead-time-option').style.display).toBe('');
      expect(document.getElementById('todo-stats-enabled-setting').checked).toBe(true);
    } finally {
      delete window.applyTodoStatsVisibility;
    }
  });
});

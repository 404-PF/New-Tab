import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { injectScript } from './helpers/inject-script.js';
import { failStorageWritesFor, flushDeferredFailureSync } from './helpers/storage-write-failures.js';

beforeAll(() => {
  injectScript('src/core/dom-ready.js');
  injectScript('src/core/utils.js');
  // toast.js provides window.showToast for todo save-error notifications.
  injectScript('src/core/toast.js');
  injectScript('src/core/confirm-dialog.js');
  injectScript('src/features/todo.js');
});

beforeEach(() => {
  // Reset the internal todos state to match the empty localStorage
  if (typeof initTodo === 'function') {
    initTodo();
  }
});

describe('Todo persistence', () => {
  it('loadTodos returns empty array when localStorage is empty', () => {
    expect(loadTodos()).toEqual([]);
  });

  it('saveTodos persists to localStorage', () => {
    const data = [{ id: '1', text: 'Test', completed: false }];
    saveTodos(data);
    expect(loadTodos()).toEqual([{ id: '1', text: 'Test', completed: false }]);
  });

  it('saveTodos failures roll back todo mutations', () => {
    addTodo('Keep me');

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      const todoId = loadTodos()[0].id;

      expect(() => editTodo(todoId, 'Updated', { priority: null, dueDate: null })).not.toThrow();
      expect(loadTodos()[0].text).toBe('Keep me');

      expect(() => toggleTodo(todoId)).not.toThrow();
      expect(loadTodos()[0].completed).toBe(false);

      expect(() => deleteTodo(todoId)).not.toThrow();
      expect(loadTodos()).toHaveLength(1);

      const todoItem = document.querySelector('.todo-item');
      expect(todoItem).not.toBeNull();
      expect(todoItem.querySelector('.todo-text')?.textContent).toBe('Keep me');
      expect(warnSpy).toHaveBeenCalled();
      expect(document.querySelector('.toast-notification')?.textContent).toContain('Failed to save todo changes');
    } finally {
      setItemSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('loadTodos handles corrupted localStorage gracefully', () => {
    localStorage.setItem('todos', 'not-json');
    expect(loadTodos()).toEqual([]);
  });

  it('loadTodos resets non-array data', () => {
    localStorage.setItem('todos', '{"foo":"bar"}');
    expect(loadTodos()).toEqual([]);
  });

  it('preserves corrupt todos payload in a backup key before the next add overwrites it', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      localStorage.setItem('todos', 'not-json');
      initTodo();

      addTodo('Fresh');

      expect(localStorage.getItem('todos_corrupt_backup')).toBe('not-json');
      expect(loadTodos().map(todo => todo.text)).toEqual(['Fresh']);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('does not overwrite a corrupt todos payload when its backup write is rejected', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.removeItem('todos_corrupt_backup');
    const realSetItem = localStorage.setItem;
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(function (key, value) {
      if (key === 'todos_corrupt_backup') return false;
      return realSetItem.call(this, key, value);
    });
    try {
      localStorage.setItem('todos', 'not-json');
      loadTodos();

      expect(saveTodos([{ id: '1', text: 'Fresh', completed: false }])).toBe(false);
      expect(localStorage.getItem('todos')).toBe('not-json');
    } finally {
      setItemSpy.mockRestore();
      saveTodos([]); // clears pendingCorruptRaw left by the rejected backup write
      warnSpy.mockRestore();
    }
  });

  it('retries the corrupt todos backup when its rejected write is reported asynchronously', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      localStorage.removeItem('todos_corrupt_backup');
      window.dispatchEvent(new CustomEvent('storageBridgeWriteError', {
        detail: { key: 'todos_corrupt_backup', value: 'not-json' }
      }));

      expect(saveTodos([{ id: '1', text: 'Fresh', completed: false }])).toBe(true);
      expect(localStorage.getItem('todos_corrupt_backup')).toBe('not-json');
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('keeps an earlier corrupt todos backup when a later payload is also corrupt', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.removeItem('todos_corrupt_backup');
    localStorage.removeItem('todos_corrupt_backup.1');
    try {
      localStorage.setItem('todos', 'first-bad');
      loadTodos();
      localStorage.setItem('todos', 'second-bad');
      loadTodos();

      expect(localStorage.getItem('todos_corrupt_backup')).toBe('first-bad');
      expect(localStorage.getItem('todos_corrupt_backup.1')).toBe('second-bad');
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('loadTodos migrates wrapped legacy todo payloads', () => {
    localStorage.setItem('todos', JSON.stringify({
      count: 2,
      todos: [
        {
          id: 'legacy-1',
          text: 'Legacy one',
          completed: false,
          createdAt: '2026-01-01T00:00:00.000Z'
        },
        {
          id: 'legacy-2',
          text: 'Legacy two',
          completed: true,
          createdAt: '2026-01-02T00:00:00.000Z'
        }
      ]
    }));

    const todos = loadTodos();

    expect(todos).toHaveLength(2);
    expect(todos.map(todo => todo.text)).toEqual(['Legacy one', 'Legacy two']);
    expect(todos[0].createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(todos[1].completed).toBe(true);
  });

  it('loadTodos migrates double-encoded todo payloads', () => {
    const legacyTodos = [
      {
        id: 'legacy-1',
        text: 'Double encoded',
        completed: false
      }
    ];
    localStorage.setItem('todos', JSON.stringify(JSON.stringify(legacyTodos)));

    const todos = loadTodos();

    expect(todos).toHaveLength(1);
    expect(todos[0].text).toBe('Double encoded');
    expect(todos[0].completed).toBe(false);
  });
});

describe('Todo CRUD', () => {
  it('addTodo creates a new todo', () => {
    addTodo('Buy milk');
    const list = loadTodos();
    expect(list).toHaveLength(1);
    expect(list[0].text).toBe('Buy milk');
    expect(list[0].completed).toBe(false);
    expect(list[0].dueDate).toBeNull();
  });

  it('addTodo ignores empty text', () => {
    addTodo('  ');
    expect(loadTodos()).toHaveLength(0);
  });

  it('addTodo rolls back when saving fails', () => {
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      addTodo('Rollback me');

      expect(loadTodos()).toHaveLength(0);
      expect(document.querySelectorAll('.todo-item')).toHaveLength(0);
      expect(warnSpy).toHaveBeenCalled();
      expect(document.querySelector('.toast-notification')?.textContent).toContain('Failed to save todo changes');
    } finally {
      setItemSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('addTodo renders a todo item in the list', () => {
    addTodo('Render me');
    const items = document.querySelectorAll('.todo-item');
    expect(items).toHaveLength(1);
    expect(items[0].querySelector('.todo-text')?.textContent).toBe('Render me');
  });

  it('renderTodos displays todo text literally', () => {
    addTodo('<b>test</b>');
    const todoText = document.querySelector('.todo-text');
    expect(todoText).not.toBeNull();
    expect(todoText.textContent).toBe('<b>test</b>');
    expect(todoText.querySelector('b')).toBeNull();
  });

  it('addTodo renders the new item in the DOM', () => {
    addTodo('Render me');
    const items = document.querySelectorAll('.todo-item');
    expect(items).toHaveLength(1);
    expect(items[0].querySelector('.todo-text')?.textContent).toBe('Render me');
  });

  it('renderTodos falls back to empty text for missing todo text', () => {
    saveTodos([
      {
        id: '1',
        completed: false,
        dueDate: null,
        createdAt: new Date().toISOString(),
        order: 0
      }
    ]);

    initTodo();

    const todoText = document.querySelector('.todo-text');
    expect(todoText).not.toBeNull();
    expect(todoText.textContent).toBe('');
  });

  it('addTodo assigns incremental order', () => {
    addTodo('First');
    addTodo('Second');
    const list = loadTodos();
    expect(list[0].order).toBe(0);
    expect(list[1].order).toBe(1);
  });

  it('toggleTodo marks a todo completed', () => {
    addTodo('Toggle me');
    const todo = loadTodos()[0];
    toggleTodo(todo.id);
    const updated = loadTodos()[0];
    expect(updated.completed).toBe(true);
    expect(updated.completedAt).toBeTruthy();
  });

  it('toggleTodo un-marks a completed todo', () => {
    addTodo('Toggle me');
    const todo = loadTodos()[0];
    toggleTodo(todo.id);
    toggleTodo(todo.id);
    const updated = loadTodos()[0];
    expect(updated.completed).toBe(false);
    expect(updated.completedAt).toBeNull();
  });

  it('editTodo updates text', () => {
    addTodo('Old text');
    const todo = loadTodos()[0];
    editTodo(todo.id, 'New text', { priority: null, dueDate: null });
    expect(loadTodos()[0].text).toBe('New text');
  });

  it('editTodo updates dueDate', () => {
    addTodo('Text');
    const todo = loadTodos()[0];
    editTodo(todo.id, 'Updated', { priority: null, dueDate: '2025-01-01' });
    expect(loadTodos()[0].dueDate).toBe('2025-01-01');
  });

  it('editTodo updates priority when a value is passed', () => {
    addTodo('With priority');
    editTodo(loadTodos()[0].id, 'Updated', { priority: 'low', dueDate: null });
    expect(loadTodos()[0].priority).toBe('low');
  });

  it('editTodo preserves existing priority when null is passed', () => {
    addTodo('With priority');
    const stored = JSON.parse(localStorage.getItem('todos'));
    stored[0].priority = 'high';
    localStorage.setItem('todos', JSON.stringify(stored));
    initTodo();

    editTodo(loadTodos()[0].id, 'Updated text', { priority: null, dueDate: null });

    expect(loadTodos()[0].priority).toBe('high');
    expect(loadTodos()[0].text).toBe('Updated text');
  });

  it('editTodo preserves undefined priority when null is passed', () => {
    addTodo('No priority');

    editTodo(loadTodos()[0].id, 'Updated text', { priority: null, dueDate: null });

    expect(loadTodos()[0].priority).toBe('medium');
    expect(loadTodos()[0].text).toBe('Updated text');
  });

  it('editTodo preserves existing dueDate when null is passed', () => {
    addTodo('With date', { dueDate: '2025-06-15' });

    editTodo(loadTodos()[0].id, 'Updated text', { priority: null, dueDate: null });

    expect(loadTodos()[0].dueDate).toBe('2025-06-15');
    expect(loadTodos()[0].text).toBe('Updated text');
  });

  it('editTodo preserves undefined dueDate when null is passed', () => {
    addTodo('No date');
    const stored = JSON.parse(localStorage.getItem('todos'));
    delete stored[0].dueDate;
    localStorage.setItem('todos', JSON.stringify(stored));
    initTodo();

    editTodo(loadTodos()[0].id, 'Updated text', { priority: null, dueDate: null });

    expect(loadTodos()[0].dueDate).toBeUndefined();
    expect(loadTodos()[0].text).toBe('Updated text');
  });

  it('migrateTodos handles save failures without throwing', () => {
    localStorage.setItem('todos', JSON.stringify([
      {
        id: 'legacy',
        text: 'Legacy todo',
        completed: true,
        createdAt: '2025-01-01T00:00:00.000Z',
        order: 0
      }
    ]));
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      expect(() => initTodo()).not.toThrow();
      expect(migrateTodos()).toBe(false);
      expect(loadTodos()[0].completedAt).toBeUndefined();
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      setItemSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('deleteTodo removes a todo', () => {
    addTodo('Delete me');
    const todo = loadTodos()[0];
    deleteTodo(todo.id);
    expect(loadTodos()).toHaveLength(0);
  });

  it('deleteTodo is idempotent', () => {
    addTodo('A');
    const todo = loadTodos()[0];
    deleteTodo(todo.id);
    deleteTodo(todo.id);
    expect(loadTodos()).toHaveLength(0);
  });
});

describe('Todo filtering', () => {
  function setFilter(status) {
    const pill = document.createElement('button');
    pill.className = 'filter-pill';
    pill.dataset.filter = status;
    handleFilterPillClick({ target: pill });
  }

  it('returns all todos by default', () => {
    addTodo('A');
    addTodo('B');
    setFilter('all');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(2);
  });

  it('filters pending todos', () => {
    addTodo('Pending');
    addTodo('Completed');
    const completed = loadTodos()[1];
    toggleTodo(completed.id);
    setFilter('pending');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('Pending');
  });

  it('filters completed todos', () => {
    addTodo('Pending');
    addTodo('Completed');
    const completed = loadTodos()[1];
    toggleTodo(completed.id);
    setFilter('completed');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('Completed');
  });

  it('filters overdue todos', () => {
    addTodo('On time');
    addTodo('Overdue');
    const list = loadTodos();
    editTodo(list[1].id, 'Overdue', { priority: null, dueDate: '2000-01-01' });
    setFilter('overdue');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('Overdue');
  });

  it('filters todos due today', () => {
    const today = formatDateISO(new Date());
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);

    addTodo('Due today');
    addTodo('Due tomorrow');
    addTodo('Due yesterday');
    addTodo('No date');
    const list = loadTodos();
    editTodo(list[0].id, 'Due today', { priority: null, dueDate: today });
    editTodo(list[1].id, 'Due tomorrow', { priority: null, dueDate: formatDateISO(tomorrow) });
    editTodo(list[2].id, 'Due yesterday', { priority: null, dueDate: formatDateISO(yesterday) });

    setFilter('today');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('Due today');
  });

  it('excludes completed todos from the today filter', () => {
    const today = formatDateISO(new Date());
    addTodo('Open today');
    addTodo('Done today');
    const list = loadTodos();
    editTodo(list[0].id, 'Open today', { priority: null, dueDate: today });
    editTodo(list[1].id, 'Done today', { priority: null, dueDate: today });
    toggleTodo(list[1].id);
    setFilter('today');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('Open today');
  });

  it('today filter composes with priority and search', () => {
    const today = formatDateISO(new Date());
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    addTodo('Today high work', { dueDate: today, priority: 'high' });
    addTodo('Today low work', { dueDate: today, priority: 'low' });
    addTodo('Tomorrow high work', { dueDate: formatDateISO(tomorrow), priority: 'high' });

    currentFilters.status = 'today';
    currentFilters.priority = 'high';
    try {
      const byPriority = filterTodos();
      expect(byPriority).toHaveLength(1);
      expect(byPriority[0].text).toBe('Today high work');

      // Priority is still active; a search narrows the same view further.
      setTodoSearchQuery('low');
      expect(filterTodos()).toHaveLength(0);
      setTodoSearchQuery('high work');
      expect(filterTodos()).toHaveLength(1);
    } finally {
      setTodoSearchQuery('');
      currentFilters.status = 'all';
      currentFilters.priority = 'all';
    }
  });

  it('refreshes the today view and badge at local midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15, 23, 59, 50)); // Sep 15, 2026 23:59:50

    try {
      // Re-init under fake timers so the midnight refresh timer is armed
      // against the faked clock instead of the real one.
      initTodo();
      addTodo('Due today', { dueDate: '2026-09-15' });
      setFilter('today');
      expect(document.querySelectorAll('.todo-item')).toHaveLength(1);
      expect(document.getElementById('badge-today').textContent).toBe('1');

      // Cross midnight into Sep 16; the scheduled refresh reruns applyFilters.
      vi.advanceTimersByTime(11000);
      expect(document.querySelectorAll('.todo-item')).toHaveLength(0);
      expect(document.getElementById('badge-today').textContent).toBe('0');
    } finally {
      vi.useRealTimers();
    }
  });

  it('filters todos due within the next 7 days under the upcoming filter (issue #1209)', () => {
    // Freeze the clock so a run that crosses local midnight between date
    // setup and filtering can't shift the upcoming window (review thread).
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15, 12));

    try {
      const today = new Date();
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const inThreeDays = new Date();
      inThreeDays.setDate(inThreeDays.getDate() + 3);
      const inSevenDays = new Date();
      inSevenDays.setDate(inSevenDays.getDate() + 7);
      const inEightDays = new Date();
      inEightDays.setDate(inEightDays.getDate() + 8);
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);

      addTodo('Due today', { dueDate: formatDateISO(today) });
      addTodo('Due tomorrow', { dueDate: formatDateISO(tomorrow) });
      addTodo('Due in 3 days', { dueDate: formatDateISO(inThreeDays) });
      addTodo('Due in 7 days', { dueDate: formatDateISO(inSevenDays) });
      addTodo('Due in 8 days', { dueDate: formatDateISO(inEightDays) });
      addTodo('Overdue', { dueDate: formatDateISO(yesterday) });
      addTodo('No date');

      setFilter('upcoming');
      const filtered = filterTodos();
      expect(filtered).toHaveLength(4);
      expect(filtered.map(todo => todo.text).sort()).toEqual([
        'Due in 3 days',
        'Due in 7 days',
        'Due today',
        'Due tomorrow'
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('excludes completed todos from the upcoming filter', () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    addTodo('Open tomorrow');
    addTodo('Done tomorrow');
    const list = loadTodos();
    editTodo(list[0].id, 'Open tomorrow', { priority: null, dueDate: formatDateISO(tomorrow) });
    editTodo(list[1].id, 'Done tomorrow', { priority: null, dueDate: formatDateISO(tomorrow) });
    toggleTodo(list[1].id);
    setFilter('upcoming');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('Open tomorrow');
  });

  it('upcoming filter composes with priority and search', () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const inThreeDays = new Date();
    inThreeDays.setDate(inThreeDays.getDate() + 3);
    addTodo('Tomorrow high work', { dueDate: formatDateISO(tomorrow), priority: 'high' });
    addTodo('Tomorrow low work', { dueDate: formatDateISO(tomorrow), priority: 'low' });
    addTodo('Later high work', { dueDate: formatDateISO(inThreeDays), priority: 'high' });

    currentFilters.status = 'upcoming';
    currentFilters.priority = 'high';
    try {
      const byPriority = filterTodos();
      expect(byPriority).toHaveLength(2);
      expect(byPriority.map(todo => todo.text).sort()).toEqual(['Later high work', 'Tomorrow high work']);

      // Priority stays active; a search narrows the same view further.
      setTodoSearchQuery('tomorrow');
      expect(filterTodos()).toHaveLength(1);
      expect(filterTodos()[0].text).toBe('Tomorrow high work');
      setTodoSearchQuery('low');
      expect(filterTodos()).toHaveLength(0);
    } finally {
      setTodoSearchQuery('');
      currentFilters.status = 'all';
      currentFilters.priority = 'all';
    }
  });

  it('counts todos due in the next 7 days in badge-upcoming', () => {
    // Frozen clock keeps the badge window stable if the run crosses midnight.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15, 12));

    try {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const inThreeDays = new Date();
      inThreeDays.setDate(inThreeDays.getDate() + 3);
      const inEightDays = new Date();
      inEightDays.setDate(inEightDays.getDate() + 8);
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);

      addTodo('Due tomorrow', { dueDate: formatDateISO(tomorrow) });
      addTodo('Due in 3 days', { dueDate: formatDateISO(inThreeDays) });
      addTodo('Due in 8 days', { dueDate: formatDateISO(inEightDays) });
      addTodo('Overdue', { dueDate: formatDateISO(yesterday) });
      addTodo('No date');
      // addTodo re-runs applyFilters, which refreshes the badge counts.
      expect(document.getElementById('badge-upcoming').textContent).toBe('2');
    } finally {
      vi.useRealTimers();
    }
  });

  it('refreshes the overdue view and badge when a timed todo passes due (issue #1205)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15, 9, 59, 50)); // Sep 15, 2026 09:59:50
    const previousStatus = currentFilters.status;

    try {
      // Re-init under fake timers so the due-minute refresh timer is armed
      // against the faked clock instead of the real one.
      initTodo();
      addTodo('Due at 10:00', { dueDate: '2026-09-15', priority: 'medium', recurrence: null, dueTime: '10:00' });
      setFilter('overdue');
      expect(document.querySelectorAll('.todo-item')).toHaveLength(0);
      expect(document.getElementById('badge-overdue').textContent).toBe('0');

      // Cross 10:00 with no further interaction; the scheduled refresh
      // reruns applyFilters so rows, badge and pill membership agree.
      vi.advanceTimersByTime(11000);
      const row = document.querySelector('.todo-item');
      expect(document.querySelectorAll('.todo-item')).toHaveLength(1);
      expect(row.classList.contains('overdue')).toBe(true);
      expect(document.getElementById('badge-overdue').textContent).toBe('1');
    } finally {
      currentFilters.status = previousStatus;
      vi.useRealTimers();
    }
  });

  it('never arms a NaN overdue timeout for a malformed persisted due date (issue #1205)', () => {
    vi.useFakeTimers();
    const previousStatus = currentFilters.status;
    // Hand-rolled recorder instead of vi.spyOn: a spy taken while fake
    // timers are active keeps the fake setTimeout as its "original", so any
    // later vi.restoreAllMocks() would write that stale fake back onto the
    // global after the clock has been uninstalled.
    const originalSetTimeout = window.setTimeout;
    const setTimeoutCalls = [];
    window.setTimeout = (...args) => {
      setTimeoutCalls.push(args);
      return originalSetTimeout.apply(window, args);
    };

    try {
      initTodo();
      // The Overdue filter hides the malformed row, so renderTodos returns
      // before formatting its date and the refresh below still gets to arm.
      setFilter('overdue');
      // The write-error resync reloads todos without migrating them, so this
      // malformed dueDate reaches scheduleTodoOverdueRefresh untouched.
      localStorage.setItem('todos', JSON.stringify([{
        id: 'malformed-due',
        text: 'Malformed due',
        completed: false,
        createdAt: '2026-09-15T09:00:00.000Z',
        priority: 'medium',
        dueDate: 'not-a-date',
        dueTime: '10:00'
      }]));

      window.dispatchEvent(new CustomEvent('storageBridgeWriteError', { detail: { key: 'todos' } }));
      vi.advanceTimersByTime(0);

      // The resync body ran: the malformed todo is loaded and counted.
      expect(document.getElementById('todo-count').textContent).toBe('0/1');
      // An invalid Date parses to a NaN flip; arming the one-shot with it
      // would make setTimeout fire immediately and re-render in a loop.
      expect(setTimeoutCalls.some(call => Number.isNaN(call[1]))).toBe(false);
    } finally {
      window.setTimeout = originalSetTimeout;
      currentFilters.status = previousStatus;
      localStorage.removeItem('todos');
      vi.useRealTimers();
    }
  });

  it('sorts incomplete before completed', () => {
    addTodo('Later');
    addTodo('Sooner');
    const list = loadTodos();
    toggleTodo(list[0].id);
    setFilter('all');
    const filtered = filterTodos();
    expect(filtered[0].text).toBe('Sooner');
    expect(filtered[1].text).toBe('Later');
  });
});

describe('Todo utilities', () => {
  it('formatDateISO returns YYYY-MM-DD', () => {
    const d = new Date(2025, 5, 15); // June 15
    expect(formatDateISO(d)).toBe('2025-06-15');
  });

  it('formatDateISO pads single-digit month and day', () => {
    const d = new Date(2025, 0, 5); // Jan 5
    expect(formatDateISO(d)).toBe('2025-01-05');
  });

  it('parseLocalDate returns a Date with local time components', () => {
    const d = parseLocalDate('2025-06-15');
    expect(d.getFullYear()).toBe(2025);
    expect(d.getMonth()).toBe(5); // June = 5
    expect(d.getDate()).toBe(15);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
  });

  it('parseLocalDate pads single-digit month and day', () => {
    const d = parseLocalDate('2025-01-05');
    expect(d.getFullYear()).toBe(2025);
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(5);
  });

  it('isOverdue returns false for today', () => {
    const today = formatDateISO(new Date());
    expect(isOverdue(today)).toBe(false);
  });

  it('getNextDueDate preserves the weekly anchor after a late completion', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 23)); // Wednesday, Sep 23, 2026

    try {
      expect(getNextDueDate('2026-09-21', 'weekly')).toBe('2026-09-28');
    } finally {
      vi.useRealTimers();
    }
  });

  // Daily advancement: the anchored result and the old rebase-to-today result
  // always coincide (today+1), so this documents an invariant; the weekly and
  // monthly cases cover the de-anchoring behavior that this PR changes.
  it('getNextDueDate returns today+1 for an overdue daily recurrence', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 23)); // Wednesday, Sep 23, 2026

    try {
      expect(getNextDueDate('2026-09-20', 'daily')).toBe('2026-09-24');
    } finally {
      vi.useRealTimers();
    }
  });

  it('getNextDueDate advances a future weekly due date by one interval', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 23)); // Wednesday, Sep 23, 2026

    try {
      expect(getNextDueDate('2026-09-30', 'weekly')).toBe('2026-10-07');
    } finally {
      vi.useRealTimers();
    }
  });

  it('getNextDueDate preserves the monthly day-of-month anchor across a short month', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 5)); // March 5, 2026

    try {
      expect(getNextDueDate('2026-01-31', 'monthly')).toBe('2026-03-31');
    } finally {
      vi.useRealTimers();
    }
  });

  it('getNextDueDate uses an explicit anchor instead of a clamped stored due date (issue #1276)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 1, 15)); // February 15, 2026

    try {
      expect(getNextDueDate('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
      expect(getNextDueDate('2026-02-28', 'monthly', 29)).toBe('2026-03-29');
      expect(getNextDueDate('2026-02-28', 'weekly', 31)).toBe('2026-03-07');
    } finally {
      vi.useRealTimers();
    }
  });

  it('monthly completion keeps the original anchor through short months', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 0, 15)); // January 15, 2026
      addTodo('Anchor toggle 1276', { dueDate: '2026-01-31', priority: 'medium', recurrence: 'monthly' });
      const todo = loadTodos().find(t => t.text === 'Anchor toggle 1276');
      expect(todo.recurrenceAnchorDay).toBe(31);

      const dates = [];
      for (const [year, month] of [[2026, 1], [2026, 2], [2026, 3]]) {
        vi.setSystemTime(new Date(year, month, 15));
        toggleTodo(todo.id);
        dates.push(loadTodos().find(t => t.id === todo.id).dueDate);
      }
      expect(dates).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
      expect(loadTodos().find(t => t.id === todo.id).recurrenceAnchorDay).toBe(31);
    } finally {
      vi.useRealTimers();
    }
  });

  it('bulk complete keeps the original monthly anchor through short months', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 0, 15)); // January 15, 2026
      addTodo('Anchor bulk 1276', { dueDate: '2026-01-31', priority: 'medium', recurrence: 'monthly' });
      const todo = loadTodos().find(t => t.text === 'Anchor bulk 1276');

      for (const [year, month, expected] of [
        [2026, 1, '2026-02-28'],
        [2026, 2, '2026-03-31']
      ]) {
        vi.setSystemTime(new Date(year, month, 15));
        selectedIds.clear();
        selectedIds.add(todo.id);
        bulkCompleteSelected();
        const stored = loadTodos().find(t => t.id === todo.id);
        expect(stored.dueDate).toBe(expected);
        expect(stored.recurrenceAnchorDay).toBe(31);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('editTodo preserves the anchor on a time-only edit but adopts an explicitly changed due date', () => {
    addTodo('Anchor edit 1276', { dueDate: '2026-01-31', priority: 'medium', recurrence: 'monthly' });
    const todo = loadTodos().find(t => t.text === 'Anchor edit 1276');
    // Stand in for a stored due date already clamped to a short month.
    saveTodos([{ ...todo, dueDate: '2026-02-28' }]);
    reloadTodosState();

    editTodo(todo.id, 'Anchor edit 1276', { priority: 'medium', dueDate: '2026-02-28', recurrence: 'monthly', dueTime: '09:00' });
    expect(loadTodos().find(t => t.id === todo.id).recurrenceAnchorDay).toBe(31);

    editTodo(todo.id, 'Anchor edit 1276', { priority: 'medium', dueDate: '2026-03-15', recurrence: 'monthly', dueTime: '09:00' });
    expect(loadTodos().find(t => t.id === todo.id).recurrenceAnchorDay).toBe(15);
  });

  it('reloadTodosState seeds the monthly anchor for legacy recurring todos', () => {
    localStorage.setItem('todos', JSON.stringify([
      { id: 'legacy-monthly', text: 'Pay rent', completed: false, dueDate: '2026-01-31', recurrence: 'monthly' }
    ]));

    reloadTodosState();

    expect(loadTodos()[0].recurrenceAnchorDay).toBe(31);
  });

  it('completing a monthly todo without a due date persists the anchor instead of drifting (issue #1276)', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 0, 31)); // January 31, 2026
      addTodo('Anchor no date 1276', { dueDate: null, priority: 'medium', recurrence: 'monthly' });
      const todo = loadTodos().find(t => t.text === 'Anchor no date 1276');
      expect(todo.dueDate).toBe(null);
      expect(todo.recurrenceAnchorDay).toBe(null);

      toggleTodo(todo.id);
      let stored = loadTodos().find(t => t.id === todo.id);
      expect(stored.dueDate).toBe('2026-02-28');
      expect(stored.recurrenceAnchorDay).toBe(31);

      vi.setSystemTime(new Date(2026, 1, 15)); // February 15, 2026
      toggleTodo(todo.id);
      stored = loadTodos().find(t => t.id === todo.id);
      expect(stored.dueDate).toBe('2026-03-31');
      expect(stored.recurrenceAnchorDay).toBe(31);
    } finally {
      vi.useRealTimers();
    }
  });

  it('bulk complete persists the monthly anchor for a todo without a due date', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 0, 31)); // January 31, 2026
      addTodo('Anchor bulk no date 1276', { dueDate: null, priority: 'medium', recurrence: 'monthly' });
      const todo = loadTodos().find(t => t.text === 'Anchor bulk no date 1276');

      selectedIds.clear();
      selectedIds.add(todo.id);
      bulkCompleteSelected();
      let stored = loadTodos().find(t => t.id === todo.id);
      expect(stored.dueDate).toBe('2026-02-28');
      expect(stored.recurrenceAnchorDay).toBe(31);

      vi.setSystemTime(new Date(2026, 1, 15)); // February 15, 2026
      selectedIds.clear();
      selectedIds.add(todo.id);
      bulkCompleteSelected();
      stored = loadTodos().find(t => t.id === todo.id);
      expect(stored.dueDate).toBe('2026-03-31');
      expect(stored.recurrenceAnchorDay).toBe(31);
    } finally {
      vi.useRealTimers();
    }
  });

  it('legacy clamped monthly todos can be re-anchored by editing the due date', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 1, 15)); // February 15, 2026
      localStorage.setItem('todos', JSON.stringify([
        { id: 'legacy-clamped', text: 'Pay rent', completed: false, dueDate: '2026-02-28', recurrence: 'monthly' }
      ]));

      reloadTodosState();
      // The observed day is kept; a clamped Feb 28 cannot be recovered without history.
      expect(loadTodos()[0].recurrenceAnchorDay).toBe(28);

      editTodo('legacy-clamped', 'Pay rent', { priority: 'medium', dueDate: '2026-03-31', recurrence: 'monthly' });
      expect(loadTodos()[0].recurrenceAnchorDay).toBe(31);

      toggleTodo('legacy-clamped');
      expect(loadTodos()[0].dueDate).toBe('2026-04-30');
    } finally {
      vi.useRealTimers();
    }
  });

  it('storage-error resync of an unanchored legacy monthly todo does not reintroduce drift (issue #1276)', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 0, 15)); // January 15, 2026
      const legacyRow = {
        id: 'legacy-resync', text: 'Pay rent', completed: false,
        createdAt: '2026-01-01T00:00:00.000Z', priority: 'medium',
        dueDate: '2026-01-31', recurrence: 'monthly'
      };
      localStorage.setItem('todos', JSON.stringify([legacyRow]));
      reloadTodosState();
      expect(loadTodos()[0].recurrenceAnchorDay).toBe(31);

      // The rollback restores the raw row with no persisted anchor.
      localStorage.setItem('todos', JSON.stringify([legacyRow]));
      window.dispatchEvent(new CustomEvent('storageBridgeWriteError', { detail: { key: 'todos' } }));
      vi.advanceTimersByTime(0);
      // Resync migrates in memory only, so the rejected write is not repeated.
      expect(JSON.parse(localStorage.getItem('todos'))[0].recurrenceAnchorDay).toBeUndefined();

      // Completing the restored row keeps its anchor instead of drifting.
      toggleTodo('legacy-resync');
      let stored = loadTodos()[0];
      expect(stored.dueDate).toBe('2026-02-28');
      expect(stored.recurrenceAnchorDay).toBe(31);

      vi.setSystemTime(new Date(2026, 1, 15)); // February 15, 2026
      toggleTodo('legacy-resync');
      stored = loadTodos()[0];
      expect(stored.dueDate).toBe('2026-03-31');
      expect(stored.recurrenceAnchorDay).toBe(31);
    } finally {
      vi.useRealTimers();
    }
  });

  it('isOverdue returns true for past date', () => {
    expect(isOverdue('2000-01-01')).toBe(true);
  });

  it('isOverdue returns false for null', () => {
    expect(isOverdue(null)).toBe(false);
  });

  it('migrateTodos does not throw', () => {
    addTodo('Migrate me');
    expect(() => migrateTodos()).not.toThrow();
    expect(loadTodos()).toHaveLength(1);
  });

});

describe('Todo clear completed', () => {
  it('clearCompleted removes completed todos', () => {
    addTodo('Keep');
    addTodo('Remove');
    const list = loadTodos();
    toggleTodo(list[1].id);
    clearCompleted();
    const confirmBtn = document.getElementById('clear-completed-confirm');
    confirmBtn.click();
    const remaining = loadTodos();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].text).toBe('Keep');
  });
});

describe('Todo validateTodoData', () => {
  it('rejects null', () => {
    expect(validateTodoData(null)).toBe(false);
  });

  it('rejects a dueTime skipped by a DST spring-forward (issue #1523)', () => {
    const originalTZ = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const base = { id: 'a', text: 'x', completed: false, dueDate: '2026-03-08' };
      expect(validateTodoData({ todos: [{ ...base, dueTime: '02:30' }] })).toBe(false);
      expect(validateTodoData({ todos: [{ ...base, dueTime: '03:30' }] })).toBe(true);
    } finally {
      if (originalTZ === undefined) delete process.env.TZ;
      else process.env.TZ = originalTZ;
    }
  });

  it('rejects non-object', () => {
    expect(validateTodoData('string')).toBe(false);
  });

  it('rejects missing todos array', () => {
    expect(validateTodoData({})).toBe(false);
  });

  it('rejects non-array todos', () => {
    expect(validateTodoData({ todos: 'not-array' })).toBe(false);
  });

  it('rejects item without id', () => {
    expect(validateTodoData({ todos: [{ text: 'foo', completed: false }] })).toBe(false);
  });

  it('rejects empty id', () => {
    expect(validateTodoData({ todos: [{ id: '', text: 'foo', completed: false }] })).toBe(false);
  });

  it('rejects empty text', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: '  ', completed: false }] })).toBe(false);
  });

  it('rejects non-boolean completed', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: 'yes' }] })).toBe(false);
  });

  it('rejects non-string dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: 123 }] })).toBe(false);
  });

  it('accepts null dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: null, createdAt: '2025-01-01T00:00:00Z', completedAt: null, order: 0 }] })).toBe(true);
  });

  it('rejects empty-string dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '' }] })).toBe(false);
  });

  it('rejects malformed dueDate format', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '12/31/2026' }] })).toBe(false);
  });

  it('rejects ISO datetime dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '2026-08-11T12:00:00' }] })).toBe(false);
  });

  it('rejects partial dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '2026-08' }] })).toBe(false);
  });

  it('accepts well-formed YYYY-MM-DD dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '2026-08-11' }] })).toBe(true);
  });

  it('rejects calendar rollover dueDate (Feb 30)', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '2026-02-30' }] })).toBe(false);
  });

  it('rejects invalid month dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '2026-13-01' }] })).toBe(false);
  });

  it('rejects invalid day dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '2026-08-32' }] })).toBe(false);
  });

  it('rejects non-leap-year Feb 29 dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '2027-02-29' }] })).toBe(false);
  });

  it('accepts leap-year Feb 29 dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, dueDate: '2028-02-29' }] })).toBe(true);
  });

  it('accepts undefined dueDate', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false }] })).toBe(true);
  });

  it('rejects non-number order', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, order: 'abc' }] })).toBe(false);
  });

  it('rejects Infinity order', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, order: Infinity }] })).toBe(false);
  });

  it('rejects -Infinity order', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, order: -Infinity }] })).toBe(false);
  });

  it('rejects NaN order', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, order: NaN }] })).toBe(false);
  });

  it('rejects negative order', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, order: -1 }] })).toBe(false);
  });

  it('rejects float order', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, order: 1.5 }] })).toBe(false);
  });

  it('accepts valid complete data', () => {
    const data = {
      todos: [
        { id: 'abc', text: 'Test', completed: false, dueDate: null, createdAt: '2025-01-01T00:00:00Z', completedAt: null, order: 0 }
      ]
    };
    expect(validateTodoData(data)).toBe(true);
  });

  it('rejects duplicate IDs', () => {
    const data = {
      todos: [
        { id: 'dup', text: 'First', completed: false },
        { id: 'dup', text: 'Second', completed: false }
      ]
    };
    expect(validateTodoData(data)).toBe(false);
  });

  it('accepts string, null, and absent details (issue #1228)', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, details: 'line one\nline two' }] })).toBe(true);
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, details: null }] })).toBe(true);
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false }] })).toBe(true);
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, details: '' }] })).toBe(true);
  });

  it('rejects non-string details (issue #1228)', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, details: 42 }] })).toBe(false);
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, details: { body: 'x' } }] })).toBe(false);
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, details: ['a'] }] })).toBe(false);
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, details: true }] })).toBe(false);
  });

  it('caps imported details at the edit modal maxlength (issue #1228)', () => {
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, details: 'x'.repeat(2000) }] })).toBe(true);
    expect(validateTodoData({ todos: [{ id: '1', text: 'foo', completed: false, details: 'x'.repeat(2001) }] })).toBe(false);
  });
});

describe('Todo import', () => {
  beforeEach(() => {
    if (typeof initTodo === 'function') {
      initTodo();
    }
  });

  it('merge imports adds new todos', () => {
    addTodo('Existing');

    const imported = [
      { id: 'new1', text: 'New 1', completed: false, dueDate: null, createdAt: '2025-01-01T00:00:00Z', completedAt: null, order: 0 },
      { id: 'new2', text: 'New 2', completed: true, completedAt: '2025-01-01T00:00:00Z', createdAt: '2025-01-01T00:00:00Z', dueDate: null, order: 1 }
    ];

    showImportDialog(imported);
    document.getElementById('import-merge-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(3);
    expect(all.find(t => t.id === 'new1').text).toBe('New 1');
    expect(all.find(t => t.id === 'new2').completed).toBe(true);
  });

  it('merge skips duplicate IDs', () => {
    addTodo('Existing');
    const existing = loadTodos()[0];

    const imported = [
      { id: existing.id, text: 'Should be skipped', completed: false }
    ];

    showImportDialog(imported);
    document.getElementById('import-merge-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(1);
    expect(all[0].text).toBe('Existing');
  });

  it('replace clears all existing todos', () => {
    addTodo('Will be removed');

    const imported = [
      { id: 'replacement', text: 'Replacement', completed: false }
    ];

    showImportDialog(imported);
    document.getElementById('import-replace-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(1);
    expect(all[0].text).toBe('Replacement');
  });

  it('merge preserves extra fields like priority', () => {
    const imported = [
      { id: 'p1', text: 'Priority todo', completed: false, priority: 'high' }
    ];

    showImportDialog(imported);
    document.getElementById('import-merge-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(1);
    expect(all[0].priority).toBe('high');
    expect(all[0].text).toBe('Priority todo');
  });

  it('merge round-trips the details field (issue #1228)', () => {
    const imported = [
      { id: 'd1', text: 'With details', completed: false, details: 'line one\nline two' },
      { id: 'd2', text: 'Without details', completed: false }
    ];

    showImportDialog(imported);
    document.getElementById('import-merge-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(2);
    expect(all.find(t => t.id === 'd1').details).toBe('line one\nline two');
    expect(all.find(t => t.id === 'd2').details).toBeNull();
  });

  it('replace preserves extra fields like priority', () => {
    addTodo('Old');

    const imported = [
      { id: 'p1', text: 'Priority todo', completed: false, priority: 'low' }
    ];

    showImportDialog(imported);
    document.getElementById('import-replace-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(1);
    expect(all[0].priority).toBe('low');
    expect(all[0].text).toBe('Priority todo');
  });

  it('replace with empty array clears all existing todos', () => {
    addTodo('One');
    addTodo('Two');

    const allBefore = loadTodos();
    expect(allBefore).toHaveLength(2);

    showImportDialog([]);
    document.getElementById('import-replace-btn').click();

    const allAfter = loadTodos();
    expect(allAfter).toHaveLength(0);
  });

  it('merge with empty array does nothing', () => {
    addTodo('Existing');

    showImportDialog([]);
    document.getElementById('import-merge-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(1);
    expect(all[0].text).toBe('Existing');
  });

  it('replace preserves array order with mixed order fields', () => {
    const imported = [
      { id: 'a', text: 'First', completed: false, order: 10 },
      { id: 'b', text: 'Second', completed: false },
      { id: 'c', text: 'Third', completed: false, order: 5 },
      { id: 'd', text: 'Fourth', completed: false }
    ];

    showImportDialog(imported);
    document.getElementById('import-replace-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(4);
    expect(all[0].id).toBe('a');
    expect(all[1].id).toBe('b');
    expect(all[2].id).toBe('c');
    expect(all[3].id).toBe('d');
  });

  it('replace assigns sequential order to items without order', () => {
    const imported = [
      { id: 'x', text: 'No order 1', completed: false },
      { id: 'y', text: 'No order 2', completed: false },
      { id: 'z', text: 'No order 3', completed: false }
    ];

    showImportDialog(imported);
    document.getElementById('import-replace-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(3);
    expect(all[0].order).toBe(0);
    expect(all[1].order).toBe(1);
    expect(all[2].order).toBe(2);
  });

  it('imports todos with CSS-special characters in IDs', () => {
    addTodo('Original');

    const imported = [
      { id: 'todo"quoted"', text: 'Has quotes in id', completed: false },
      { id: 'todo]bracket[', text: 'Has brackets in id', completed: false },
      { id: 'todo\\backslash', text: 'Has backslash in id', completed: false }
    ];

    showImportDialog(imported);
    document.getElementById('import-merge-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(4);
    expect(all.find(t => t.id === 'todo"quoted"').text).toBe('Has quotes in id');
    expect(all.find(t => t.id === 'todo]bracket[').text).toBe('Has brackets in id');
    expect(all.find(t => t.id === 'todo\\backslash').text).toBe('Has backslash in id');
  });

  it('replaces stale imported data when dialog is re-opened with a new file', () => {
    const first = [
      { id: 'a', text: 'First file', completed: false }
    ];
    const second = [
      { id: 'b', text: 'Second file', completed: false }
    ];

    showImportDialog(first);
    showImportDialog(second);
    document.getElementById('import-merge-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(1);
    expect(all[0].text).toBe('Second file');
  });

  it('replaces stale data with replace action after re-opening dialog', () => {
    addTodo('Existing');

    const first = [
      { id: 'x', text: 'First file', completed: false }
    ];
    const second = [
      { id: 'y', text: 'Second file', completed: false }
    ];

    showImportDialog(first);
    showImportDialog(second);
    document.getElementById('import-replace-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(1);
    expect(all[0].text).toBe('Second file');
  });

  it('merge appends imported todos after existing legacy items without order', () => {
    // Simulate legacy items that predate the order field
    const legacy = [
      { id: 'old1', text: 'Legacy 1', completed: false, createdAt: '2020-01-01T00:00:00Z' },
      { id: 'old2', text: 'Legacy 2', completed: false, createdAt: '2020-06-01T00:00:00Z' }
    ];
    localStorage.setItem('todos', JSON.stringify(legacy));
    initTodo();

    const imported = [
      { id: 'new1', text: 'Imported 1', completed: false },
      { id: 'new2', text: 'Imported 2', completed: false }
    ];

    showImportDialog(imported);
    document.getElementById('import-merge-btn').click();

    const all = loadTodos();
    expect(all).toHaveLength(4);
    const sorted = filterTodos();
    // Legacy items should come first (in order by createdAt), imported items after
    expect(sorted[0].id).toBe('old1');
    expect(sorted[1].id).toBe('old2');
    expect(sorted[2].id).toBe('new1');
    expect(sorted[3].id).toBe('new2');
  });

  it('replace renders imported items in file array order regardless of order field', () => {
    const imported = [
      { id: 'a', text: 'First', completed: false, order: 10 },
      { id: 'b', text: 'Second', completed: false },
      { id: 'c', text: 'Third', completed: false, order: 5 },
      { id: 'd', text: 'Fourth', completed: false }
    ];

    showImportDialog(imported);
    document.getElementById('import-replace-btn').click();

    const sorted = filterTodos();
    expect(sorted).toHaveLength(4);
    expect(sorted[0].id).toBe('a');
    expect(sorted[1].id).toBe('b');
    expect(sorted[2].id).toBe('c');
    expect(sorted[3].id).toBe('d');
  });

  it('merge closes dialog when save fails', () => {
    addTodo('Original');

    const imported = [
      { id: 'new1', text: 'New 1', completed: false }
    ];

    showImportDialog(imported);
    const dialog = document.getElementById('import-todos-dialog');
    expect(dialog.classList.contains('ai-confirm-open')).toBe(true);

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage full');
    });

    try {
      document.getElementById('import-merge-btn').click();

      expect(dialog.classList.contains('ai-confirm-open')).toBe(false);
      const all = loadTodos();
      expect(all).toHaveLength(1);
      expect(all[0].text).toBe('Original');
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it('replace closes dialog when save fails', () => {
    addTodo('Original');

    const imported = [
      { id: 'replaced', text: 'Replaced', completed: false }
    ];

    showImportDialog(imported);
    const dialog = document.getElementById('import-todos-dialog');
    expect(dialog.classList.contains('ai-confirm-open')).toBe(true);

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage full');
    });

    try {
      document.getElementById('import-replace-btn').click();

      expect(dialog.classList.contains('ai-confirm-open')).toBe(false);
      const all = loadTodos();
      expect(all).toHaveLength(1);
      expect(all[0].text).toBe('Original');
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it('merge dialog can be re-opened cleanly after save failure', () => {
    addTodo('Original');

    const imported = [
      { id: 'new1', text: 'New 1', completed: false }
    ];

    showImportDialog(imported);

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage full');
    });

    try {
      document.getElementById('import-merge-btn').click();
      const dialog = document.getElementById('import-todos-dialog');
      expect(dialog.classList.contains('ai-confirm-open')).toBe(false);

      setItemSpy.mockRestore();
      showImportDialog(imported);
      expect(dialog.classList.contains('ai-confirm-open')).toBe(true);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it('replace dialog can be re-opened cleanly after save failure', () => {
    addTodo('Original');

    const imported = [
      { id: 'replaced', text: 'Replaced', completed: false }
    ];

    showImportDialog(imported);

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage full');
    });

    try {
      document.getElementById('import-replace-btn').click();
      const dialog = document.getElementById('import-todos-dialog');
      expect(dialog.classList.contains('ai-confirm-open')).toBe(false);

      setItemSpy.mockRestore();
      showImportDialog(imported);
      expect(dialog.classList.contains('ai-confirm-open')).toBe(true);
    } finally {
      setItemSpy.mockRestore();
    }
  });
});

describe('Todo drag-and-drop with filter', () => {
  beforeEach(() => {
    // Drag reordering only sticks in manual sort mode (issue #1013)
    setTodoSort('manual');
  });

  function simulateDrop(draggedId, dropTargetId) {
    const draggedEl = document.createElement('li');
    draggedEl.className = 'todo-item';
    draggedEl.dataset.id = draggedId;

    const dropTarget = document.createElement('li');
    dropTarget.className = 'todo-item';
    dropTarget.dataset.id = dropTargetId;

    // Simulate the dragstart handler behavior
    handleDragStart({ target: draggedEl, preventDefault: () => {} });

    handleDrop({
      preventDefault: () => {},
      target: dropTarget
    });

    handleDragEnd({ target: draggedEl, preventDefault: () => {} });
  }

  it('preserves hidden todo order when reordering under a filter', () => {
    // Create 5 todos: A, B, C, D, E
    addTodo('A');
    addTodo('B');
    addTodo('C');
    addTodo('D');
    addTodo('E');

    // Mark C and E as completed (they will be hidden under 'pending' filter)
    const list = loadTodos();
    const c = list.find(t => t.text === 'C');
    const e = list.find(t => t.text === 'E');
    toggleTodo(c.id);
    toggleTodo(e.id);

    // Switch to pending filter (shows A, B, D)
    const pill = document.createElement('button');
    pill.className = 'filter-pill';
    pill.dataset.filter = 'pending';
    handleFilterPillClick({ target: pill });

    // Drag D before B in the filtered view
    const pending = filterTodos();
    const d = pending.find(t => t.text === 'D');
    const b = pending.find(t => t.text === 'B');
    simulateDrop(d.id, b.id);

    // Clear filter and check order
    const allPill = document.createElement('button');
    allPill.className = 'filter-pill';
    allPill.dataset.filter = 'all';
    handleFilterPillClick({ target: allPill });

    const all = filterTodos();
    // Expected order: A, D, B, C, E (C and E maintain their relative positions)
    expect(all).toHaveLength(5);
    expect(all[0].text).toBe('A');
    expect(all[1].text).toBe('D');
    expect(all[2].text).toBe('B');
    expect(all[3].text).toBe('C');
    expect(all[4].text).toBe('E');
  });

  it('maintains unique order values after filtered drag-and-drop', () => {
    addTodo('A');
    addTodo('B');
    addTodo('C');

    const list = loadTodos();
    const b = list.find(t => t.text === 'B');
    toggleTodo(b.id);

    // Filter to pending (shows A, C)
    const pill = document.createElement('button');
    pill.className = 'filter-pill';
    pill.dataset.filter = 'pending';
    handleFilterPillClick({ target: pill });

    // Drag C before A
    const pending = filterTodos();
    const c = pending.find(t => t.text === 'C');
    const a = pending.find(t => t.text === 'A');
    simulateDrop(c.id, a.id);

    // All order values should be unique
    const allTodos = loadTodos();
    const orders = allTodos.map(t => t.order);
    const uniqueOrders = new Set(orders);
    expect(uniqueOrders.size).toBe(orders.length);
  });

  it('does not corrupt the underlying todos order for hidden items', () => {
    addTodo('A');
    addTodo('B');
    addTodo('C');
    addTodo('D');
    addTodo('E');

    const list = loadTodos();
    const c = list.find(t => t.text === 'C');
    const e = list.find(t => t.text === 'E');
    toggleTodo(c.id);
    toggleTodo(e.id);

    // Switch to pending filter (shows A, B, D)
    const pill = document.createElement('button');
    pill.className = 'filter-pill';
    pill.dataset.filter = 'pending';
    handleFilterPillClick({ target: pill });

    // Drag D before B
    const pending = filterTodos();
    const d = pending.find(t => t.text === 'D');
    const b = pending.find(t => t.text === 'B');
    simulateDrop(d.id, b.id);

    // Verify the underlying todos array order directly
    const saved = loadTodos();
    const savedTexts = saved.map(t => t.text);

    // Visible rows are written back into the slots they already occupied,
    // so hidden items never move (issue #1060): slots 0, 1, 3 hold the
    // reordered visible rows A, D, B; slots 2 and 4 keep C and E in place.
    expect(savedTexts[0]).toBe('A');
    expect(savedTexts[1]).toBe('D');
    expect(savedTexts[2]).toBe('C');
    expect(savedTexts[3]).toBe('B');
    expect(savedTexts[4]).toBe('E');
  });
});

describe('Todo sort order (issue #1013)', () => {
  beforeEach(() => {
    currentFilters.status = 'all';
    currentFilters.priority = 'all';
  });

  function simulateDrop(draggedId, dropTargetId) {
    const draggedEl = document.createElement('li');
    draggedEl.className = 'todo-item';
    draggedEl.dataset.id = draggedId;

    const dropTarget = document.createElement('li');
    dropTarget.className = 'todo-item';
    dropTarget.dataset.id = dropTargetId;

    handleDragStart({ target: draggedEl, preventDefault: () => {} });
    handleDrop({
      preventDefault: () => {},
      target: dropTarget
    });
    handleDragEnd({ target: draggedEl, preventDefault: () => {} });
  }

  function dateDaysFromNow(days) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return formatDateISO(date);
  }

  it('defaults to due sort when no preference is stored', () => {
    expect(localStorage.getItem('todoSortOrder')).toBeNull();
    initTodo();
    expect(getTodoSort()).toBe('due');
  });

  it('falls back to due sort for an invalid stored preference', () => {
    localStorage.setItem('todoSortOrder', 'bogus');
    initTodo();
    expect(getTodoSort()).toBe('due');
  });

  it('persists the sort preference and restores it after re-init', () => {
    setTodoSort('manual');
    expect(localStorage.getItem('todoSortOrder')).toBe('manual');

    // Simulate a reload: initTodo re-reads the stored preference
    initTodo();
    expect(getTodoSort()).toBe('manual');
  });

  it('due sort keeps dated todos before undated ones, soonest first', () => {
    addTodo('No date');
    addTodo('Next week', { dueDate: dateDaysFromNow(7) });
    addTodo('Tomorrow', { dueDate: dateDaysFromNow(1) });

    setTodoSort('due');
    const texts = filterTodos().map(todo => todo.text);
    expect(texts).toEqual(['Tomorrow', 'Next week', 'No date']);
  });

  it('manual sort keeps a dragged item in its new position across re-renders and reloads', () => {
    addTodo('A');
    addTodo('B');
    addTodo('C');
    setTodoSort('manual');

    const list = loadTodos();
    simulateDrop(list[2].id, list[0].id); // drag C before A

    expect(filterTodos().map(todo => todo.text)).toEqual(['C', 'A', 'B']);

    // A re-render (e.g. toggling another todo) must not snap the order back
    addTodo('D');
    expect(filterTodos().map(todo => todo.text)).toEqual(['C', 'A', 'B', 'D']);

    // Nor must a reload
    initTodo();
    expect(filterTodos().map(todo => todo.text)).toEqual(['C', 'A', 'B', 'D']);
  });

  it('ignores drops outside manual sort mode', () => {
    addTodo('A');
    addTodo('B');
    setTodoSort('due');

    const before = JSON.stringify(loadTodos());
    const list = loadTodos();
    simulateDrop(list[1].id, list[0].id);
    expect(JSON.stringify(loadTodos())).toBe(before);
  });

  it('priority sort orders high before medium before low', () => {
    addTodo('Medium one');
    addTodo('Low one', { dueDate: null, priority: 'low' });
    addTodo('High one', { dueDate: null, priority: 'high' });
    addTodo('High two', { dueDate: null, priority: 'high' });

    setTodoSort('priority');
    const texts = filterTodos().map(todo => todo.text);
    expect(texts).toEqual(['High one', 'High two', 'Medium one', 'Low one']);
  });

  it('created sort orders oldest first', () => {
    addTodo('First');
    addTodo('Second');
    addTodo('Third');

    setTodoSort('created');
    const texts = filterTodos().map(todo => todo.text);
    expect(texts).toEqual(['First', 'Second', 'Third']);
  });

  it('az sort orders alphabetically', () => {
    addTodo('banana');
    addTodo('Apple');
    addTodo('cherry');

    setTodoSort('az');
    const texts = filterTodos().map(todo => todo.text);
    expect(texts).toEqual(['Apple', 'banana', 'cherry']);
  });

  it('keeps completed todos last in non-due sort modes', () => {
    addTodo('Done');
    addTodo('Pending');
    const done = loadTodos()[0];
    toggleTodo(done.id);

    setTodoSort('az');
    const texts = filterTodos().map(todo => todo.text);
    expect(texts).toEqual(['Pending', 'Done']);
  });

  it('updates the sort from the select control', () => {
    addTodo('A');
    addTodo('B');

    const select = document.getElementById('todo-sort-select');
    select.value = 'manual';
    select.dispatchEvent(new Event('change'));

    expect(getTodoSort()).toBe('manual');
    expect(localStorage.getItem('todoSortOrder')).toBe('manual');
  });

  it('renders rows draggable only in manual sort mode', () => {
    addTodo('A');

    setTodoSort('due');
    expect(document.querySelector('.todo-item').draggable).toBe(false);

    setTodoSort('manual');
    expect(document.querySelector('.todo-item').draggable).toBe(true);
  });

  it('renders completed rows non-draggable even in manual sort mode', () => {
    addTodo('Done');
    const doneId = loadTodos()[0].id;
    toggleTodo(doneId);

    setTodoSort('manual');
    const row = document.querySelector('.todo-item.completed');
    expect(row).not.toBeNull();
    expect(row.draggable).toBe(false);
  });

  it('appends new todos after legacy todos that lack an order field in manual sort', () => {
    // Legacy rows predating the order field fall back to createdAt
    localStorage.setItem('todos', JSON.stringify([
      { id: 'old1', text: 'Legacy 1', completed: false, createdAt: new Date(Date.now() - 120000).toISOString() },
      { id: 'old2', text: 'Legacy 2', completed: false, createdAt: new Date(Date.now() - 60000).toISOString() }
    ]));
    initTodo();
    setTodoSort('manual');

    addTodo('Fresh');
    expect(filterTodos().map(todo => todo.text)).toEqual(['Legacy 1', 'Legacy 2', 'Fresh']);
  });

  it('falls back to manual order when a created-sort timestamp is invalid', () => {
    localStorage.setItem('todos', JSON.stringify([
      { id: 'good', text: 'Dated', completed: false, createdAt: new Date(Date.now() - 60000).toISOString() },
      { id: 'bad', text: 'No date', completed: false, createdAt: 'not-a-date' }
    ]));
    initTodo();
    setTodoSort('created');

    // Invalid createdAt must not poison the comparator (NaN !== 0 short-
    // circuits the manual-order fallback): both rows fall back to their
    // manual-order values (createdAt ms vs 0 for the invalid one), so the
    // invalid row sorts first instead of relying on NaN-treated-as-equal.
    expect(filterTodos().map(todo => todo.text)).toEqual(['No date', 'Dated']);
  });
});

describe('Todo reminders', () => {
  beforeEach(() => {
    localStorage.removeItem('todoReminderEnabled');
    localStorage.removeItem('todoReminderLeadTime');
    if (typeof initTodo === 'function') initTodo();
  });

  it('scheduleTodoReminderCheck does not throw when chrome.runtime is available', () => {
    addTodo('Test task', { dueDate: '2026-12-31' });
    expect(() => scheduleTodoReminderCheck()).not.toThrow();
  });

  it('scheduleTodoReminderCheck sends syncTodos message', () => {
    const sendMessageSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    addTodo('Remind me', { dueDate: '2026-12-25' });
    expect(sendMessageSpy).toHaveBeenCalledWith({ type: 'syncTodos', todoId: expect.any(String), todos: expect.any(String), sentAt: expect.any(Number) });
    sendMessageSpy.mockRestore();
  });

  it('scheduleTodoReminderCheck sends resetNotified when re-enabling reminders', () => {
    const sendMessageSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    addTodo('Remind me', { dueDate: '2026-12-25' });
    sendMessageSpy.mockClear();
    scheduleTodoReminderCheck(null, true);
    expect(sendMessageSpy).toHaveBeenCalledWith({ type: 'syncTodos', todoId: undefined, todos: expect.any(String), sentAt: expect.any(Number), resetNotified: true });
    sendMessageSpy.mockRestore();
  });

  it('addTodo triggers scheduleTodoReminderCheck', () => {
    const sendMessageSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    try {
      addTodo('Test', { dueDate: '2026-12-31' });
      const todos = loadTodos();
      expect(sendMessageSpy).toHaveBeenCalledWith(expect.objectContaining({ type: 'syncTodos', todoId: todos[todos.length - 1].id }));
    } finally {
      sendMessageSpy.mockRestore();
    }
  });

  it('editTodo triggers scheduleTodoReminderCheck', () => {
    addTodo('Original', { dueDate: '2026-12-31' });
    const todos = loadTodos();
    const sendMessageSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    try {
      editTodo(todos[0].id, 'Updated', { priority: null, dueDate: '2026-12-30' });
      expect(sendMessageSpy).toHaveBeenCalledWith(expect.objectContaining({ type: 'syncTodos', todoId: todos[0].id }));
    } finally {
      sendMessageSpy.mockRestore();
    }
  });

  it('toggleTodo triggers scheduleTodoReminderCheck', () => {
    addTodo('Test', { dueDate: '2026-12-31' });
    const todos = loadTodos();
    const sendMessageSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    try {
      toggleTodo(todos[0].id);
      expect(sendMessageSpy).toHaveBeenCalledWith(expect.objectContaining({ type: 'syncTodos', todoId: todos[0].id }));
    } finally {
      sendMessageSpy.mockRestore();
    }
  });

  it('deleteTodo triggers scheduleTodoReminderCheck', () => {
    addTodo('Test', { dueDate: '2026-12-31' });
    const todos = loadTodos();
    const sendMessageSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    try {
      deleteTodo(todos[0].id);
      expect(sendMessageSpy).toHaveBeenCalledWith(expect.objectContaining({ type: 'syncTodos', todoId: todos[0].id }));
    } finally {
      sendMessageSpy.mockRestore();
    }
  });

  it('scheduleTodoReminderCheck tolerates missing chrome.runtime', () => {
    const origRuntime = chrome.runtime;
    chrome.runtime = undefined;
    expect(() => scheduleTodoReminderCheck()).not.toThrow();
    chrome.runtime = origRuntime;
  });

  it('scheduleTodoReminderCheck logs warning and falls back to alarm on sendMessage rejection', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(chrome.runtime, 'sendMessage').mockRejectedValue(new Error('no worker'));
    chrome.alarms._alarms = {};

    scheduleTodoReminderCheck('todo-1');
    await vi.waitFor(() => expect(warnSpy).toHaveBeenCalled());

    expect(warnSpy.mock.calls[0][0]).toContain('Reminder sync message failed');
    expect(chrome.alarms._alarms['todoReminderCheck']).toEqual({ periodInMinutes: 1 });
    warnSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('scheduleTodoReminderCheck does not throw when sendMessage rejects and chrome.alarms is undefined', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(chrome.runtime, 'sendMessage').mockRejectedValue(new Error('no worker'));
    const origAlarms = chrome.alarms;
    chrome.alarms = undefined;

    expect(() => scheduleTodoReminderCheck('todo-1')).not.toThrow();
    await vi.waitFor(() => expect(warnSpy).toHaveBeenCalled());

    expect(warnSpy.mock.calls.some(args => String(args[0]).includes('chrome.alarms is unavailable'))).toBe(true);
    warnSpy.mockRestore();
    chrome.alarms = origAlarms;
    vi.restoreAllMocks();
  });

  it('scheduleTodoReminderCheck falls back to alarm on synchronous sendMessage error', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(chrome.runtime, 'sendMessage').mockImplementation(() => { throw new Error('context invalidated'); });
    chrome.alarms._alarms = {};

    scheduleTodoReminderCheck('todo-1');

    expect(warnSpy).toHaveBeenCalledWith('Failed to send reminder sync message:', expect.any(Error));
    expect(chrome.alarms._alarms['todoReminderCheck']).toEqual({ periodInMinutes: 1 });
    warnSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('alarm name in fallback matches ALARM_NAME in service-worker.js', () => {
    const todoCode = readFileSync(resolve(process.cwd(), 'src/features/todo.js'), 'utf-8');
    const swCode = readFileSync(resolve(process.cwd(), 'backgrounds/service-worker.js'), 'utf-8');

    const swMatch = swCode.match(/ALARM_NAME\s*=\s*'([^']+)'/);
    expect(swMatch).not.toBeNull();
    const alarmName = swMatch[1];

    expect(todoCode).toContain(`'${alarmName}'`);
  });

  it('fallback alarm is periodic and never creates a one-shot', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(chrome.runtime, 'sendMessage').mockRejectedValue(new Error('context invalidated'));
    chrome.alarms._alarms = {};

    scheduleTodoReminderCheck('todo-1');
    await vi.waitFor(() => expect(warnSpy).toHaveBeenCalled());

    const alarm = chrome.alarms._alarms['todoReminderCheck'];
    expect(alarm).toEqual({ periodInMinutes: 1 });
    expect(alarm).not.toHaveProperty('delayInMinutes');

    // Verify source never creates a one-shot fallback via static analysis
    const todoCode = readFileSync(resolve(process.cwd(), 'src/features/todo.js'), 'utf-8');
    const fallbackMatch = todoCode.match(/function createReminderAlarmFallback[\s\S]*?chrome\.alarms\.create\([^)]+\)/);
    expect(fallbackMatch).not.toBeNull();
    expect(fallbackMatch[0]).toContain('periodInMinutes');
    expect(fallbackMatch[0]).not.toContain('delayInMinutes');
    // Fallback must check existing alarm first so repeated failures don't reset timer
    expect(todoCode).toContain('chrome.alarms.get');
    expect(todoCode).toContain('!alarm.periodInMinutes');

    warnSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('fallback preserves periodic shape when periodic alarm already exists', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(chrome.runtime, 'sendMessage').mockRejectedValue(new Error('Extension context invalidated'));
    chrome.alarms._alarms = { todoReminderCheck: { periodInMinutes: 1 } };
    const createSpy = vi.spyOn(chrome.alarms, 'create');

    scheduleTodoReminderCheck('todo-2');
    await vi.waitFor(() => expect(warnSpy).toHaveBeenCalled());

    expect(chrome.alarms._alarms['todoReminderCheck']).toEqual({ periodInMinutes: 1 });
    expect(chrome.alarms._alarms['todoReminderCheck']).not.toHaveProperty('delayInMinutes');
    // Should not reset an already-periodic alarm (avoids postponing next check)
    expect(createSpy).not.toHaveBeenCalled();

    warnSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('fallback repairs an existing one-shot alarm back to periodic', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(chrome.runtime, 'sendMessage').mockRejectedValue(new Error('no worker'));
    // Simulate stale one-shot left by old buggy fallback
    chrome.alarms._alarms = { todoReminderCheck: { delayInMinutes: 1 } };

    scheduleTodoReminderCheck('todo-3');
    await vi.waitFor(() => expect(warnSpy).toHaveBeenCalled());

    expect(chrome.alarms._alarms['todoReminderCheck']).toEqual({ periodInMinutes: 1 });

    warnSpy.mockRestore();
    vi.restoreAllMocks();
  });
});

describe('Todo priority', () => {
  beforeEach(() => {
    if (typeof initTodo === 'function') {
      initTodo();
    }
  });

  it('addTodo assigns medium priority by default', () => {
    addTodo('Default priority');
    expect(loadTodos()[0].priority).toBe('medium');
  });

  it('addTodo assigns specified priority', () => {
    addTodo('High priority', { dueDate: null, priority: 'high' });
    expect(loadTodos()[0].priority).toBe('high');
  });

  it('addTodo assigns low priority', () => {
    addTodo('Low priority', { dueDate: null, priority: 'low' });
    expect(loadTodos()[0].priority).toBe('low');
  });

  it('addTodo defaults to medium when null priority is passed', () => {
    addTodo('Null priority', { dueDate: null, priority: null });
    expect(loadTodos()[0].priority).toBe('medium');
  });

  it('addTodo defaults to medium when empty string is passed', () => {
    addTodo('Empty priority', { dueDate: null, priority: '' });
    expect(loadTodos()[0].priority).toBe('medium');
  });

  it('editTodo updates priority', () => {
    addTodo('Test');
    const todo = loadTodos()[0];
    editTodo(todo.id, 'Updated', { priority: 'high', dueDate: null });
    expect(loadTodos()[0].priority).toBe('high');
  });

  // Helper function to simulate priority filter pill click
  function setPriorityFilter(priority) {
    const pill = document.createElement('button');
    pill.className = 'filter-pill';
    pill.dataset.filter = priority;
    pill.dataset.filterType = 'priority';
    handleFilterPillClick({ target: pill });
  }

  it('filterTodos filters by high priority', () => {
    addTodo('High', { dueDate: null, priority: 'high' });
    addTodo('Medium', { dueDate: null, priority: 'medium' });
    addTodo('Low', { dueDate: null, priority: 'low' });
    setPriorityFilter('high');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('High');
    setPriorityFilter('all');
  });

  it('filterTodos filters by low priority', () => {
    addTodo('High', { dueDate: null, priority: 'high' });
    addTodo('Medium', { dueDate: null, priority: 'medium' });
    addTodo('Low', { dueDate: null, priority: 'low' });
    setPriorityFilter('low');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('Low');
    setPriorityFilter('all');
  });

  it('filterTodos filters by medium priority', () => {
    addTodo('High', { dueDate: null, priority: 'high' });
    addTodo('Medium', { dueDate: null, priority: 'medium' });
    addTodo('Low', { dueDate: null, priority: 'low' });
    setPriorityFilter('medium');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('Medium');
    setPriorityFilter('all');
  });

  it('updateFilterCounts counts medium-priority todos in badge-medium', () => {
    addTodo('High', { dueDate: null, priority: 'high' });
    addTodo('Medium one', { dueDate: null, priority: 'medium' });
    addTodo('Medium two');
    addTodo('Low', { dueDate: null, priority: 'low' });
    // addTodo re-runs applyFilters, which refreshes the badge counts.
    expect(document.getElementById('badge-high').textContent).toBe('1');
    expect(document.getElementById('badge-medium').textContent).toBe('2');
    expect(document.getElementById('badge-low').textContent).toBe('1');
  });

  it('filterTodos returns all when priority filter is all', () => {
    addTodo('High', { dueDate: null, priority: 'high' });
    addTodo('Medium', { dueDate: null, priority: 'medium' });
    currentFilters.priority = 'all';
    const filtered = filterTodos();
    expect(filtered).toHaveLength(2);
  });

  it('filterTodos combines status and priority filters', () => {
    addTodo('High pending', { dueDate: null, priority: 'high' });
    addTodo('High completed', { dueDate: null, priority: 'high' });
    addTodo('Low pending', { dueDate: null, priority: 'low' });
    const highTodo = loadTodos().find(t => t.text === 'High completed');
    toggleTodo(highTodo.id);
    currentFilters.status = 'pending';
    currentFilters.priority = 'high';
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('High pending');
    currentFilters.status = 'all';
    currentFilters.priority = 'all';
  });

  it('todos without priority are treated as medium for filtering', () => {
    addTodo('No priority set');
    const stored = JSON.parse(localStorage.getItem('todos'));
    delete stored[0].priority;
    localStorage.setItem('todos', JSON.stringify(stored));
    initTodo();
    currentFilters.priority = 'medium';
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('No priority set');
    currentFilters.priority = 'all';
  });

  it('priority persists across save/load', () => {
    addTodo('Persistent', { dueDate: null, priority: 'high' });
    const reloaded = loadTodos();
    expect(reloaded[0].priority).toBe('high');
  });

  it('handleFilterPillClick handles priority filter type', () => {
    addTodo('A', { dueDate: null, priority: 'high' });
    addTodo('B', { dueDate: null, priority: 'low' });
    const pill = document.createElement('button');
    pill.className = 'filter-pill';
    pill.dataset.filter = 'high';
    pill.dataset.filterType = 'priority';
    handleFilterPillClick({ target: pill });
    expect(currentFilters.priority).toBe('high');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('A');
    currentFilters.priority = 'all';
  });

  it('handleFilterPillClick handles medium priority pill', () => {
    addTodo('A', { dueDate: null, priority: 'high' });
    addTodo('B', { dueDate: null, priority: 'medium' });
    addTodo('C', { dueDate: null, priority: 'low' });
    const pill = document.createElement('button');
    pill.className = 'filter-pill';
    pill.dataset.filter = 'medium';
    pill.dataset.filterType = 'priority';
    handleFilterPillClick({ target: pill });
    expect(currentFilters.priority).toBe('medium');
    const filtered = filterTodos();
    expect(filtered).toHaveLength(1);
    expect(filtered[0].text).toBe('B');
    currentFilters.priority = 'all';
  });

  it('handleFilterPillClick defaults to status filter type', () => {
    const pill = document.createElement('button');
    pill.className = 'filter-pill';
    pill.dataset.filter = 'pending';
    handleFilterPillClick({ target: pill });
    expect(currentFilters.status).toBe('pending');
    currentFilters.status = 'all';
  });

  it('getSelectedPriority returns active button priority', () => {
    const container = document.createElement('div');
    container.className = 'priority-selector';
    const lowBtn = document.createElement('button');
    lowBtn.className = 'priority-selector-btn';
    lowBtn.dataset.priority = 'low';
    const medBtn = document.createElement('button');
    medBtn.className = 'priority-selector-btn active';
    medBtn.dataset.priority = 'medium';
    container.appendChild(lowBtn);
    container.appendChild(medBtn);
    document.body.appendChild(container);
    expect(getSelectedPriority()).toBe('medium');
    container.remove();
  });

  it('getSelectedPriority returns medium when no button is active', () => {
    expect(getSelectedPriority()).toBe('medium');
  });

  it('renderTodos shows priority badge for non-medium todos', () => {
    addTodo('High task', { dueDate: null, priority: 'high' });
    const badge = document.querySelector('.todo-priority-badge');
    expect(badge).not.toBeNull();
    expect(badge.textContent).toBe(window.i18n.t('priorityHigh'));
    expect(badge.classList.contains('priority-high')).toBe(true);
  });

  it('renderTodos does not show priority badge for medium todos', () => {
    addTodo('Medium task', { dueDate: null, priority: 'medium' });
    const badge = document.querySelector('.todo-priority-badge');
    expect(badge).toBeNull();
  });

  it('renderTodos shows low priority badge', () => {
    addTodo('Low task', { dueDate: null, priority: 'low' });
    const badge = document.querySelector('.todo-priority-badge');
    expect(badge).not.toBeNull();
    expect(badge.textContent).toBe(window.i18n.t('priorityLow'));
    expect(badge.classList.contains('priority-low')).toBe(true);
  });

  it('renderTodos localizes priority badge text through i18n.t', () => {
    // #999: badge text must come from the translation keys, not capitalization.
    const originalT = window.i18n.t;
    window.i18n.t = (key) => (key === 'priorityHigh' ? 'Hoch' : originalT(key));

    try {
      addTodo('High task', { dueDate: null, priority: 'high' });
      const badge = document.querySelector('.todo-priority-badge');
      expect(badge).not.toBeNull();
      expect(badge.textContent).toBe('Hoch');
    } finally {
      window.i18n.t = originalT;
    }
  });

  it('renderTodos falls back to the capitalized raw value for unknown priorities', () => {
    // Unknown priorities must not masquerade as the Medium label.
    addTodo('Urgent task', { dueDate: null, priority: 'urgent' });
    const badge = document.querySelector('.todo-priority-badge');
    expect(badge).not.toBeNull();
    expect(badge.textContent).toBe('Urgent');
    expect(badge.classList.contains('priority-urgent')).toBe(true);
  });

  it('renderTodos does not show priority badge for todos without explicit priority (treated as medium)', () => {
    addTodo('Legacy todo');
    const badge = document.querySelector('.todo-priority-badge');
    expect(badge).toBeNull();
  });

  it('renderTodos batches DOM inserts via DocumentFragment', () => {
    addTodo('First');
    addTodo('Second');
    addTodo('Third');

    const todoList = document.getElementById('todo-list');
    const spy = vi.spyOn(todoList, 'appendChild');

    renderTodos();

    const fragmentCalls = spy.mock.calls.filter(
      call => call[0] instanceof DocumentFragment
    );
    expect(fragmentCalls).toHaveLength(1);
    spy.mockRestore();
  });
});

describe('Service worker checkReminders', () => {
  beforeAll(() => {
    injectScript('backgrounds/service-worker.js');
  });

  beforeEach(() => {
    chrome.notifications._notifications = {};
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function seedReminderStorage(todos, { notified = {}, warned = {} } = {}) {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: notified,
      warnedInvalidDueDates: warned
    }, resolve));
  }

  it('creates notification for todo within reminder window', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const todos = [{ id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30'
    }, resolve));

    await checkReminders();

    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    const notif = chrome.notifications._notifications[notifKeys[0]];
    expect(notif.message).toContain('Buy groceries');
  });

  it('does not re-notify already notified todo', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const todos = [{ id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: { 't1_2026-05-20': Date.now() }
    }, resolve));

    await checkReminders();

    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
  });

  it('re-notifies after completing and reopening a todo', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const todos = [{ id: 't1', text: 'Buy groceries', completed: true, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: { 't1_2026-05-20': Date.now() }
    }, resolve));

    await checkReminders();
    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);

    todos[0].completed = false;
    await new Promise(resolve => chrome.storage.local.set({ todos: JSON.stringify(todos) }, resolve));

    await checkReminders();
    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(1);
  });

  it('removes stale notified entry when todo is deleted', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const initialNotified = { 't1_2026-05-20': Date.now() };
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify([]),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: initialNotified
    }, resolve));

    await checkReminders();

    const data = await new Promise(resolve => chrome.storage.local.get('todoReminderNotified', resolve));
    expect(data.todoReminderNotified).toEqual({});
  });

  it('fires notification after due date changes', async () => {
    vi.setSystemTime(new Date('2026-05-21T23:30:00'));
    const todos = [{ id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-21' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: { 't1_2026-05-20': Date.now() }
    }, resolve));

    await checkReminders();

    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    const notif = chrome.notifications._notifications[notifKeys[0]];
    expect(notif.message).toContain('Buy groceries');
  });

  it('does not notify past-due todo', async () => {
    vi.setSystemTime(new Date('2026-05-22T00:00:00'));
    const todos = [{ id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30'
    }, resolve));

    await checkReminders();

    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
  });

  it('skips check when reminders are disabled', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const todos = [{ id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'false',
      todoReminderLeadTime: '30'
    }, resolve));

    await checkReminders();

    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
  });

  it('handles empty todos array gracefully', async () => {
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify([]),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30'
    }, resolve));

    await expect(checkReminders()).resolves.toBeUndefined();
    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
  });

  it('handles invalid todo JSON gracefully', async () => {
    await new Promise(resolve => chrome.storage.local.set({
      todos: 'not-json',
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30'
    }, resolve));

    await expect(checkReminders()).resolves.toBeUndefined();
    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
  });

  it('creates separate notifications for multiple due todos at the same time', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const todos = [
      { id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' },
      { id: 't2', text: 'Pay bills', completed: false, dueDate: '2026-05-20' }
    ];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30'
    }, resolve));

    await checkReminders();

    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(2);
    // Each notification should have a unique ID (derived from todo.id)
    expect(notifKeys[0]).not.toBe(notifKeys[1]);
    expect(chrome.notifications._notifications[notifKeys[0]].message).toContain('Buy groceries');
    expect(chrome.notifications._notifications[notifKeys[1]].message).toContain('Pay bills');
  });

  it('clearing notified entry from storage enables re-notification', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const todos = [{ id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: { 't1_2026-05-20': Date.now() }
    }, resolve));

    // Should be suppressed (already notified)
    await checkReminders();
    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);

    // Clear the notified entry (simulates what the message handler does on mutation)
    await new Promise(resolve => chrome.storage.local.set({ todoReminderNotified: {} }, resolve));

    // Now re-check should fire
    await checkReminders();
    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(1);
    const notif = Object.values(chrome.notifications._notifications)[0];
    expect(notif.message).toContain('Buy groceries');
  });

  it('clearing a single todo notified entry does not affect other todos', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const todos = [
      { id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' },
      { id: 't2', text: 'Pay bills', completed: false, dueDate: '2026-05-20' }
    ];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: { 't1_2026-05-20': Date.now(), 't2_2026-05-20': Date.now() }
    }, resolve));

    // Clear only t1's notified entry
    const data = await new Promise(resolve => chrome.storage.local.get('todoReminderNotified', resolve));
    delete data.todoReminderNotified['t1_2026-05-20'];
    await new Promise(resolve => chrome.storage.local.set({ todoReminderNotified: data.todoReminderNotified }, resolve));

    // Only t1 should re-notify; t2 remains suppressed
    await checkReminders();
    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    expect(notifKeys[0]).toBe('todo_reminder_t1');
  });

  it('pending check flag queues follow-up check for mutations during in-flight processing', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));

    // Set up initial state with no due todos
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify([]),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {}
    }, resolve));

    // Stub chrome.storage.local.get to delay on the first call
    let resolveFirstGet;
    const originalGet = chrome.storage.local.get.bind(chrome.storage.local);
    const getSpy = vi.spyOn(chrome.storage.local, 'get').mockImplementationOnce((keys, callback) => {
      return new Promise(resolve => {
        resolveFirstGet = () => {
          originalGet(keys, callback).then(resolve);
        };
      });
    });

    // Start first checkReminders — it will hang at getFromStorage
    const firstPromise = checkReminders();

    // Update storage while first check is in flight (simulate a todo mutation)
    const todos = [{ id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({ todos: JSON.stringify(todos) }, resolve));

    // Second call queues behind the in-flight check; its promise settles only
    // after the queued check has actually run.
    const secondPromise = checkReminders();

    // Resolve the first call's storage hang
    resolveFirstGet();

    // Wait for the first check + follow-up to complete
    await firstPromise;
    await secondPromise;

    // The follow-up should have processed the mutated todo and fired a notification
    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    expect(chrome.notifications._notifications[notifKeys[0]].message).toContain('Buy groceries');

    getSpy.mockRestore();
  });

  it('clears desktop notification when stale notified entry is removed', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const clearSpy = vi.spyOn(chrome.notifications, 'clear');
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify([]),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: { 't1_2026-05-20': Date.now() }
    }, resolve));

    await checkReminders();

    expect(clearSpy).toHaveBeenCalledWith('todo_reminder_t1');
    clearSpy.mockRestore();
  });

  it('does not clear notification for valid notified entry', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const clearSpy = vi.spyOn(chrome.notifications, 'clear');
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify([{ id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' }]),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: { 't1_2026-05-20': Date.now() }
    }, resolve));

    await checkReminders();

    expect(clearSpy).not.toHaveBeenCalled();
    clearSpy.mockRestore();
  });

  it('uses passed todos instead of stale storage data', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    // Set stale todos in storage (empty list)
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify([]),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {}
    }, resolve));

    // Pass fresh todos with a due todo that would trigger notification
    const freshTodos = JSON.stringify([{ id: 't1', text: 'Buy groceries', completed: false, dueDate: '2026-05-20' }]);
    await checkReminders(freshTodos);

    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    expect(chrome.notifications._notifications[notifKeys[0]].message).toContain('Buy groceries');
  });

  it('falls back to storage when no todos passed', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify([{ id: 't1', text: 'From storage', completed: false, dueDate: '2026-05-20' }]),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {}
    }, resolve));

    await checkReminders();

    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    expect(chrome.notifications._notifications[notifKeys[0]].message).toContain('From storage');
  });

  it('handleStartup creates alarm when none exists', () => {
    chrome.alarms._alarms = {};
    handleStartup();
    expect(chrome.alarms._alarms).toHaveProperty('todoReminderCheck');
    expect(chrome.alarms._alarms['todoReminderCheck']).toEqual({ periodInMinutes: 1 });
  });

  it('handleStartup does not overwrite existing alarm', () => {
    chrome.alarms._alarms = { todoReminderCheck: { periodInMinutes: 5 } };
    handleStartup();
    expect(chrome.alarms._alarms['todoReminderCheck']).toEqual({ periodInMinutes: 5 });
  });

  it('uses latest data from pending re-entrant call', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify([]),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {}
    }, resolve));

    let resolveFirstGet;
    const originalGet = chrome.storage.local.get.bind(chrome.storage.local);
    const getSpy = vi.spyOn(chrome.storage.local, 'get').mockImplementationOnce((keys, callback) => {
      return new Promise(resolve => {
        resolveFirstGet = () => {
          originalGet(keys, callback).then(resolve);
        };
      });
    });

    const firstPromise = checkReminders(JSON.stringify([{ id: 't1', text: 'First data', completed: false, dueDate: '2026-05-20' }]));

    // Queues behind the in-flight check and settles once that queued run
    // finishes with the latest data.
    const secondPromise = checkReminders(JSON.stringify([{ id: 't2', text: 'Second data', completed: false, dueDate: '2026-05-20' }]));

    resolveFirstGet();
    await firstPromise;
    await secondPromise;

    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    expect(chrome.notifications._notifications[notifKeys[0]].message).toContain('Second data');
    expect(chrome.notifications._notifications[notifKeys[0]].message).not.toContain('First data');

    getSpy.mockRestore();
  });

  it('handles chrome.notifications.create rejection gracefully', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const createSpy = vi.spyOn(chrome.notifications, 'create').mockRejectedValue(new Error('Permission denied'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify([{ id: 't1', text: 'Fail notif', completed: false, dueDate: '2026-05-20' }]),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {}
    }, resolve));

    await expect(checkReminders()).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith('Failed to create todo reminder notification:', expect.any(Error));

    // No notification was created, so the reminder stays unmarked and retryable.
    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
    const data = await new Promise(resolve => chrome.storage.local.get('todoReminderNotified', resolve));
    expect(data.todoReminderNotified).toEqual({});

    createSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('fires notification at due date when leadTime is 0 (at due time)', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:59:59'));
    const todos = [{ id: 't1', text: 'Last minute task', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: {}
    }, resolve));

    await checkReminders();

    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    expect(chrome.notifications._notifications[notifKeys[0]].message).toContain('Last minute task');
  });

  it('does not fire 30 minutes before due date when leadTime is 0', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:29:59'));
    const todos = [{ id: 't1', text: 'Too early', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: {}
    }, resolve));

    await checkReminders();

    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
  });

  it('notifications.onClicked opens New-Tab.html and clears notification', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const todos = [{ id: 't1', text: 'Click test', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {}
    }, resolve));

    await checkReminders();

    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    const notifId = notifKeys[0];
    expect(notifId).toMatch(/^todo_reminder_/);

    const tabsSpy = vi.spyOn(chrome.tabs, 'create');
    const clearSpy = vi.spyOn(chrome.notifications, 'clear');

    const listener = chrome.notifications.onClicked._listeners[0];
    expect(listener).toBeDefined();
    listener(notifId);

    expect(tabsSpy).toHaveBeenCalledWith({ url: 'New-Tab.html' });
    expect(clearSpy).toHaveBeenCalledWith(notifId);

    tabsSpy.mockRestore();
    clearSpy.mockRestore();
  });

  it('clearing notified entries re-enables suppressed notifications', async () => {
    vi.setSystemTime(new Date('2026-05-20T23:30:00'));
    const todos = [{ id: 't1', text: 'Suppressed task', completed: false, dueDate: '2026-05-20' }];
    await new Promise(resolve => chrome.storage.local.set({
      todos: JSON.stringify(todos),
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: { 't1_2026-05-20': Date.now() }
    }, resolve));

    // Should be suppressed
    await checkReminders();
    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);

    // Clear the notified suppression
    await new Promise(resolve => chrome.storage.local.set({ todoReminderNotified: {} }, resolve));

    // Now the notification should fire
    await checkReminders();
    const notifKeys = Object.keys(chrome.notifications._notifications);
    expect(notifKeys).toHaveLength(1);
    expect(chrome.notifications._notifications[notifKeys[0]].message).toContain('Suppressed task');
  });

  it('interleaving alarm check and syncTodos reset preserves empty notified map', async () => {
    await seedReminderStorage(
      [{ id: 't1', text: 'Task A', completed: false, dueDate: '2026-05-20' }],
      { notified: { 't1_2026-05-20': Date.now(), 't2_2026-05-20': Date.now() } }
    );

    let resolveFirstGet;
    const originalGet = chrome.storage.local.get.bind(chrome.storage.local);
    const getSpy = vi.spyOn(chrome.storage.local, 'get').mockImplementationOnce((keys, callback) => {
      return new Promise(resolve => {
        resolveFirstGet = () => {
          originalGet(keys, callback).then(resolve);
        };
      });
    });

    const firstPromise = checkReminders();
    // While first alarm check is blocked, dispatch syncTodos with resetNotified
    // (routed through the same serialized checkReminders queue). Use empty todos
    // so the second run does not re-create a notification via evaluateDueReminders.
    checkReminders(JSON.stringify([]), { resetNotified: true });

    resolveFirstGet();
    await firstPromise;

    const data = await new Promise(resolve => chrome.storage.local.get('todoReminderNotified', resolve));
    expect(data.todoReminderNotified).toEqual({});

    getSpy.mockRestore();
  });

  it('clears todo notification even when storage map has no matching key (diverged state)', async () => {
    await seedReminderStorage(
      [{ id: 't1', text: 'Task', completed: false, dueDate: '2026-05-20' }],
      { notified: {} }
    );
    // Simulate a diverged Chrome notification that was not cleared from storage
    chrome.notifications._notifications['todo_reminder_t1'] = { message: 'stale' };
    const clearSpy = vi.spyOn(chrome.notifications, 'clear');

    await checkReminders(JSON.stringify([{ id: 't1', text: 'Task', completed: false, dueDate: '2026-05-20' }]), { todoId: 't1' });

    expect(clearSpy).toHaveBeenCalledWith('todo_reminder_t1');
    clearSpy.mockRestore();
  });

});

describe('Todo subtasks', () => {
  it('addSubtask creates a subtask on a todo', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Subtask 1');
    const updated = loadTodos()[0];
    expect(updated.subtasks).toHaveLength(1);
    expect(updated.subtasks[0].text).toBe('Subtask 1');
    expect(updated.subtasks[0].checked).toBe(false);
  });

  it('addSubtask ignores empty text', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, '  ');
    expect(loadTodos()[0].subtasks).toBeUndefined();
  });

  it('addSubtask returns false for non-existent todo', () => {
    expect(addSubtask('nonexistent', 'text')).toBe(false);
  });

  it('addSubtask creates subtasks array if missing', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    expect(todo.subtasks).toBeUndefined();
    addSubtask(todo.id, 'First');
    expect(loadTodos()[0].subtasks).toHaveLength(1);
  });

  it('addSubtask rolls back on save failure', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage full');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      addSubtask(todo.id, 'Should fail');
      const after = loadTodos()[0];
      expect(after.subtasks).toBeUndefined();
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      setItemSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('deleteSubtask removes a subtask', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Sub 1');
    addSubtask(todo.id, 'Sub 2');
    const subtasks = loadTodos()[0].subtasks;
    deleteSubtask(todo.id, subtasks[0].id);
    const updated = loadTodos()[0];
    expect(updated.subtasks).toHaveLength(1);
    expect(updated.subtasks[0].text).toBe('Sub 2');
  });

  it('deleteSubtask returns false for non-existent subtask', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Real subtask');
    expect(deleteSubtask(todo.id, 'fake')).toBe(false);
    const updated = loadTodos()[0];
    expect(updated.subtasks).toHaveLength(1);
    expect(updated.subtasks[0].text).toBe('Real subtask');
  });

  it('toggleSubtask toggles checked state', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Check me');
    const subId = loadTodos()[0].subtasks[0].id;
    toggleSubtask(todo.id, subId);
    expect(loadTodos()[0].subtasks[0].checked).toBe(true);
    toggleSubtask(todo.id, subId);
    expect(loadTodos()[0].subtasks[0].checked).toBe(false);
  });

  it('toggleSubtask returns false for non-existent subtask', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Real subtask');
    expect(toggleSubtask(todo.id, 'fake')).toBe(false);
    const updated = loadTodos()[0];
    expect(updated.subtasks).toHaveLength(1);
    expect(updated.subtasks[0].text).toBe('Real subtask');
    expect(updated.subtasks[0].checked).toBe(false);
  });

  it('updateSubtaskText changes text', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Old text');
    const subId = loadTodos()[0].subtasks[0].id;
    updateSubtaskText(todo.id, subId, 'New text');
    expect(loadTodos()[0].subtasks[0].text).toBe('New text');
  });

  it('updateSubtaskText ignores empty text', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Original');
    const subId = loadTodos()[0].subtasks[0].id;
    updateSubtaskText(todo.id, subId, '  ');
    expect(loadTodos()[0].subtasks[0].text).toBe('Original');
  });

  it('getSubtaskProgress returns null for todos without subtasks', () => {
    addTodo('No subs');
    const todo = loadTodos()[0];
    expect(getSubtaskProgress(todo)).toBeNull();
  });

  it('getSubtaskProgress returns correct counts', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'A');
    addSubtask(todo.id, 'B');
    addSubtask(todo.id, 'C');
    const subs = loadTodos()[0].subtasks;
    toggleSubtask(todo.id, subs[0].id);
    const progress = getSubtaskProgress(loadTodos()[0]);
    expect(progress).toEqual({ done: 1, total: 3 });
  });

  it('subtasks persist in localStorage', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Persistent');
    const stored = JSON.parse(localStorage.getItem('todos'));
    expect(stored[0].subtasks).toHaveLength(1);
    expect(stored[0].subtasks[0].text).toBe('Persistent');
  });

  it('backward compatibility: todos without subtasks render fine', () => {
    addTodo('Legacy todo');
    const items = document.querySelectorAll('.todo-item');
    expect(items).toHaveLength(1);
    expect(items[0].querySelector('.todo-subtasks')).toBeNull();
  });

  it('subtasks render in the main todo list', () => {
    // Subtask toggle accessible names come from i18n, not hardcoded English (issue #1059).
    const originalT = window.i18n.t;
    window.i18n.t = (key, replacements) => (key === 'todoSubtaskToggleAria'
      ? `Alternar subtarefa: ${replacements ? replacements.text : ''}`
      : originalT.call(window.i18n, key, replacements));
    try {
      addTodo('Parent');
      const todo = loadTodos()[0];
      addSubtask(todo.id, 'Sub A');
      addSubtask(todo.id, 'Sub B');
      const items = document.querySelectorAll('.todo-item');
      expect(items).toHaveLength(1);
      const subtasks = items[0].querySelectorAll('.todo-subtask-item');
      expect(subtasks).toHaveLength(2);
      const checkbox = items[0].querySelector('.todo-subtask-checkbox');
      expect(checkbox.getAttribute('aria-label')).toBe('Alternar subtarefa: Sub A');
    } finally {
      window.i18n.t = originalT;
    }
  });

  it('progress badge renders for todos with subtasks', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'A');
    addSubtask(todo.id, 'B');
    const badge = document.querySelector('.todo-subtask-progress');
    expect(badge).not.toBeNull();
    expect(badge.textContent).toBe('0/2');
  });

  it('no progress badge for todos without subtasks', () => {
    addTodo('No subs');
    expect(document.querySelector('.todo-subtask-progress')).toBeNull();
  });

  it('subtasks included in validateTodoData', () => {
    const data = {
      todos: [{
        id: '1', text: 'Test', completed: false,
        subtasks: [{ id: 's1', text: 'Sub', checked: false }]
      }]
    };
    expect(validateTodoData(data)).toBe(true);
  });

  it('validateTodoData rejects invalid subtask structure', () => {
    const data = {
      todos: [{
        id: '1', text: 'Test', completed: false,
        subtasks: [{ id: 's1', text: 'Sub', checked: 'yes' }]
      }]
    };
    expect(validateTodoData(data)).toBe(false);
  });

  it('validateTodoData rejects non-array subtasks', () => {
    const data = {
      todos: [{
        id: '1', text: 'Test', completed: false,
        subtasks: 'not-array'
      }]
    };
    expect(validateTodoData(data)).toBe(false);
  });

  it('subtasks included in import/export round-trip', () => {
    // Create a todo with subtasks
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Export me');
    addSubtask(todo.id, 'Another subtask');

    // Export the data (simulate the export format)
    const exported = loadTodos();
    const data = { version: 1, count: exported.length, todos: exported };
    expect(validateTodoData(data)).toBe(true);
    expect(data.todos[0].subtasks).toHaveLength(2);

    // Clear todos and reimport to test true round-trip
    localStorage.removeItem('todos');
    initTodo();
    expect(loadTodos()).toHaveLength(0);

    // Import the exported data
    showImportDialog(data.todos);
    document.getElementById('import-replace-btn').click();

    // Verify subtasks survived the round-trip
    const reimported = loadTodos();
    expect(reimported).toHaveLength(1);
    expect(reimported[0].text).toBe('Parent');
    expect(reimported[0].subtasks).toHaveLength(2);
    expect(reimported[0].subtasks[0].text).toBe('Export me');
    expect(reimported[0].subtasks[1].text).toBe('Another subtask');
  });

  it('subtasks survive cloneTodos deep copy', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'Clone me');
    const cloned = cloneTodos(loadTodos());
    expect(cloned[0].subtasks).toHaveLength(1);
    // Mutating clone should not affect original
    cloned[0].subtasks[0].text = 'Mutated';
    expect(loadTodos()[0].subtasks[0].text).toBe('Clone me');
  });

  it('addSubtask clears input-like value after success', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    const result = addSubtask(todo.id, '  New subtask  ');
    expect(result).toBe(true);
    const updated = loadTodos()[0];
    expect(updated.subtasks).toHaveLength(1);
    expect(updated.subtasks[0].text).toBe('New subtask');
  });

  it('addSubtask on todo with existing subtasks appends to the end', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    addSubtask(todo.id, 'First');
    addSubtask(todo.id, 'Second');
    addSubtask(todo.id, 'Third');
    const updated = loadTodos()[0];
    expect(updated.subtasks.map(st => st.text)).toEqual(['First', 'Second', 'Third']);
  });

  it('deleteSubtask on todo without subtasks returns false', () => {
    addTodo('No subs');
    const todo = loadTodos()[0];
    expect(deleteSubtask(todo.id, 'fake-id')).toBe(false);
  });

  it('toggleSubtask on todo without subtasks returns false', () => {
    addTodo('No subs');
    const todo = loadTodos()[0];
    expect(toggleSubtask(todo.id, 'fake-id')).toBe(false);
  });

  it('addSubtask respects MAX_SUBTASKS limit', () => {
    addTodo('Parent');
    const todo = loadTodos()[0];
    for (let i = 0; i < 50; i++) {
      addSubtask(todo.id, `Sub ${i}`);
    }
    expect(loadTodos()[0].subtasks).toHaveLength(50);
    expect(addSubtask(todo.id, 'One too many')).toBe(false);
    expect(loadTodos()[0].subtasks).toHaveLength(50);
  });

  it('saveEdit with pending subtask rolls back on save failure', () => {
    addTodo('Parent');
    const todoId = loadTodos()[0].id;

    // Open the modal so editModalState.currentTodoId is set
    openEditModal(todoId);

    // Mock localStorage to fail on save
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage full');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      // Set the text input so saveEdit doesn't bail out early
      const textInput = document.getElementById('todo-edit-text');
      if (textInput) textInput.value = 'Updated text';

      // Set the subtask input with pending text
      const subtaskInput = document.getElementById('todo-edit-subtask-input');
      if (subtaskInput) subtaskInput.value = 'Pending sub';

      saveEdit();

      // The pending subtask should be rolled back — subtasks should remain empty
      const after = loadTodos()[0];
      expect(after.subtasks).toBeUndefined();
      // The todo text should also remain unchanged
      expect(after.text).toBe('Parent');
    } finally {
      setItemSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('Enter in the edit text input is ignored during IME composition', () => {
    addTodo('Parent');
    const todoId = loadTodos()[0].id;
    openEditModal(todoId);

    const textInput = document.getElementById('todo-edit-text');
    textInput.value = 'Composed text';
    textInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
    textInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229 }));
    expect(loadTodos()[0].text).toBe('Parent');

    textInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(loadTodos()[0].text).toBe('Composed text');
  });

  it('closeEditModal clears pending state and subtask input', () => {
    addTodo('Parent');
    const todoId = loadTodos()[0].id;

    openEditModal(todoId);

    // Simulate pending state
    editModalState.pendingSubtaskIds.add('test-subtask-id');

    // Set subtask input value
    const subtaskInput = document.getElementById('todo-edit-subtask-input');
    if (subtaskInput) subtaskInput.value = 'Some text';

    closeEditModal();

    expect(editModalState.pendingSubtaskIds.size).toBe(0);
    expect(editModalState.currentTodoId).toBeNull();
    if (subtaskInput) {
      expect(subtaskInput.value).toBe('');
      expect(subtaskInput.disabled).toBe(false);
    }
  });
});

describe('Todo details field (issue #1228)', () => {
  it('addTodo stores details: null by default', () => {
    addTodo('Plain todo');
    expect(loadTodos()[0].details).toBeNull();
  });

  it('addTodo stores trimmed multiline details from the trailing argument', () => {
    addTodo('With notes', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: '  line one\nline two  ' });
    expect(loadTodos()[0].details).toBe('line one\nline two');
  });

  it('addTodo normalizes blank details to null', () => {
    addTodo('Blank notes', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: '   \n  ' });
    expect(loadTodos()[0].details).toBeNull();
  });

  it('editTodo sets and clears details while other fields stay intact', () => {
    addTodo('Task');
    const id = loadTodos()[0].id;

    expect(editTodo(id, 'Task', { priority: 'high', dueDate: null, recurrence: null, details: 'first\nsecond' })).toBe(true);
    expect(loadTodos()[0].details).toBe('first\nsecond');
    expect(loadTodos()[0].priority).toBe('high');

    expect(editTodo(id, 'Task', { priority: 'high', dueDate: null, recurrence: null, details: '' })).toBe(true);
    expect(loadTodos()[0].details).toBeNull();
    expect(loadTodos()[0].priority).toBe('high');
  });

  it('editTodo without the details argument leaves details unchanged', () => {
    addTodo('Task', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: 'keep me' });
    const id = loadTodos()[0].id;

    expect(editTodo(id, 'Renamed')).toBe(true);
    expect(loadTodos()[0].details).toBe('keep me');
    expect(loadTodos()[0].text).toBe('Renamed');
  });

  it('details survive a reload of the stored todos', () => {
    addTodo('Task', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: 'persisted context' });
    initTodo();
    expect(loadTodos()[0].details).toBe('persisted context');
  });

  it('migrateTodos gives legacy todos details: null and drops non-strings', () => {
    localStorage.setItem('todos', JSON.stringify([
      { id: 'legacy-1', text: 'Legacy one', completed: false, createdAt: '2026-01-01T00:00:00Z' },
      { id: 'legacy-2', text: 'Legacy two', completed: false, createdAt: '2026-01-02T00:00:00Z', details: 42 },
      { id: 'legacy-3', text: 'Legacy three', completed: false, createdAt: '2026-01-03T00:00:00Z', details: '  ' }
    ]));
    initTodo();

    const stored = loadTodos();
    expect(stored[0].details).toBeNull();
    expect(stored[1].details).toBeNull();
    expect(stored[2].details).toBeNull();
  });

  it('openEditModal populates the details textarea and saveEdit persists it', () => {
    addTodo('Task');
    const id = loadTodos()[0].id;
    const detailsInput = document.getElementById('todo-edit-details');

    openEditModal(id);
    expect(detailsInput.value).toBe('');

    detailsInput.value = 'step one\nstep two';
    saveEdit();

    expect(loadTodos()[0].details).toBe('step one\nstep two');

    openEditModal(id);
    expect(detailsInput.value).toBe('step one\nstep two');
  });

  it('saveEdit with an empty details textarea clears stored details', () => {
    addTodo('Task', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: 'to be cleared' });
    const id = loadTodos()[0].id;
    const detailsInput = document.getElementById('todo-edit-details');

    openEditModal(id);
    expect(detailsInput.value).toBe('to be cleared');

    detailsInput.value = '';
    saveEdit();

    expect(loadTodos()[0].details).toBeNull();
    expect(loadTodos()[0].text).toBe('Task');
  });

  it('renders a collapsed details block only when details are non-empty', () => {
    addTodo('No details');
    addTodo('Has details', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: 'some context' });

    const items = document.querySelectorAll('.todo-item');
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('.todo-details')).toBeNull();

    const details = items[1].querySelector('.todo-details');
    expect(details).not.toBeNull();
    const body = details.querySelector('.todo-details-body');
    expect(body.hidden).toBe(true);
    expect(body.textContent).toBe('some context');
    const toggle = details.querySelector('.todo-details-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('renders details with textContent so markup stays literal', () => {
    addTodo('Injection', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: '<img src=x onerror="alert(1)">' });

    const body = document.querySelector('.todo-details-body');
    expect(body.textContent).toBe('<img src=x onerror="alert(1)">');
    expect(body.querySelector('img')).toBeNull();
  });

  it('clicking the details toggle expands and collapses the block', () => {
    addTodo('Task', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: 'context' });
    const toggle = document.querySelector('.todo-details-toggle');
    const body = document.querySelector('.todo-details-body');

    toggle.click();
    expect(body.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    toggle.click();
    expect(body.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the expanded state across re-renders', () => {
    addTodo('Task', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: 'context' });
    document.querySelector('.todo-details-toggle').click();

    renderTodos();

    expect(document.querySelector('.todo-details-body').hidden).toBe(false);
    expect(document.querySelector('.todo-details-toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('drops expansion state once the todo is deleted', () => {
    addTodo('First', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: 'first context' });
    document.querySelector('.todo-details-toggle').click();
    deleteTodo(loadTodos()[0].id);

    addTodo('Second', { dueDate: null, priority: 'medium', recurrence: null, dueTime: null, details: 'second context' });
    expect(document.querySelector('.todo-details-body').hidden).toBe(true);
    expect(document.querySelector('.todo-details-toggle').getAttribute('aria-expanded')).toBe('false');
  });
});

describe('Date picker month navigation', () => {
  it('custom picker advances exactly one month from the 31st', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 31)); // Jan 31, 2026

    try {
      // Fresh buttons so only the newly initialized picker instance listens
      const prevBtn = document.createElement('button');
      prevBtn.id = 'prev-month';
      const nextBtn = document.createElement('button');
      nextBtn.id = 'next-month';
      document.body.replaceChild(prevBtn, document.getElementById('prev-month'));
      document.body.replaceChild(nextBtn, document.getElementById('next-month'));

      window.initCustomDatePicker();

      // Jan 31 → Feb (previously rolled over to Mar 3)
      nextBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(document.getElementById('calendar-month').textContent).toBe('February');
      expect(document.getElementById('calendar-year').textContent).toBe('2026');

      // Feb 28 → Mar, not Apr
      nextBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(document.getElementById('calendar-month').textContent).toBe('March');
      expect(document.getElementById('calendar-year').textContent).toBe('2026');

      // Mar 28 → Feb
      prevBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(document.getElementById('calendar-month').textContent).toBe('February');
      expect(document.getElementById('calendar-year').textContent).toBe('2026');
    } finally {
      vi.useRealTimers();
    }
  });

  it('custom picker goes back from March 31 to February', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 31)); // Mar 31, 2026

    try {
      // Fresh button so only the newly initialized picker instance listens
      const prevBtn = document.createElement('button');
      prevBtn.id = 'prev-month';
      document.body.replaceChild(prevBtn, document.getElementById('prev-month'));

      window.initCustomDatePicker();

      // Mar 31 → Feb 28 (previously rolled over to Mar 3)
      prevBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(document.getElementById('calendar-month').textContent).toBe('February');
      expect(document.getElementById('calendar-year').textContent).toBe('2026');
    } finally {
      vi.useRealTimers();
    }
  });

  it('inline picker advances exactly one month from the 31st', () => {
    addTodo('Pay rent', { dueDate: '2026-01-31' });
    renderTodos();

    const dueDateElement = document.querySelector('.todo-due-date.clickable');
    expect(dueDateElement).not.toBeNull();
    dueDateElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    let picker = document.querySelector('.inline-date-picker');
    expect(picker).not.toBeNull();
    expect(picker.querySelector('.inline-calendar-month').textContent).toBe('January');
    expect(picker.querySelector('.inline-calendar-year').textContent).toBe('2026');

    // Jan 31 → Feb (previously rolled over to Mar 3)
    picker.querySelector('.inline-next-month').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    picker = document.querySelector('.inline-date-picker');
    expect(picker.querySelector('.inline-calendar-month').textContent).toBe('February');
    expect(picker.querySelector('.inline-calendar-year').textContent).toBe('2026');

    // Feb 28 → Mar, not Apr
    picker.querySelector('.inline-next-month').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    picker = document.querySelector('.inline-date-picker');
    expect(picker.querySelector('.inline-calendar-month').textContent).toBe('March');
    expect(picker.querySelector('.inline-calendar-year').textContent).toBe('2026');

    // Mar 28 → Feb
    picker.querySelector('.inline-prev-month').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    picker = document.querySelector('.inline-date-picker');
    expect(picker.querySelector('.inline-calendar-month').textContent).toBe('February');
    expect(picker.querySelector('.inline-calendar-year').textContent).toBe('2026');
  });

  it('inline picker goes back from March 31 to February', () => {
    addTodo('Pay rent', { dueDate: '2026-03-31' });
    renderTodos();

    const dueDateElement = document.querySelector('.todo-due-date.clickable');
    expect(dueDateElement).not.toBeNull();
    dueDateElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    let picker = document.querySelector('.inline-date-picker');
    expect(picker).not.toBeNull();
    expect(picker.querySelector('.inline-calendar-month').textContent).toBe('March');
    expect(picker.querySelector('.inline-calendar-year').textContent).toBe('2026');

    // Mar 31 → Feb 28 (previously rolled over to Mar 3)
    picker.querySelector('.inline-prev-month').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    picker = document.querySelector('.inline-date-picker');
    expect(picker.querySelector('.inline-calendar-month').textContent).toBe('February');
    expect(picker.querySelector('.inline-calendar-year').textContent).toBe('2026');
  });
});

describe('Inline picker re-anchor after time-only edit (issue #1092)', () => {
  it('rebinds the open picker to the rebuilt row when only the time changes', () => {
    addTodo('Pay rent', { dueDate: '2026-01-31' });
    renderTodos();

    const dueDateElement = document.querySelector('.todo-due-date.clickable');
    expect(dueDateElement).not.toBeNull();
    dueDateElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const picker = document.querySelector('.inline-date-picker');
    expect(picker).not.toBeNull();
    expect(picker._dueDateElement).toBe(dueDateElement);

    const todoId = picker.dataset.todoId;
    const timeInput = picker.querySelector('.inline-due-time');
    expect(timeInput).not.toBeNull();
    timeInput.focus();
    expect(document.activeElement).toBe(timeInput);
    timeInput.value = '15:30';
    timeInput.dispatchEvent(new Event('change', { bubbles: true }));

    // applyFilters() re-rendered the rows, so the pre-edit anchor is detached.
    // The picker must be re-bound to the rebuilt row, otherwise scroll/resize
    // repositioning measures a detached node (all-zero rect) and snaps the
    // picker to the viewport corner.
    const rebuiltAnchor = document.querySelector(`.todo-due-date[data-todo-id="${todoId}"]`);
    expect(rebuiltAnchor).not.toBeNull();
    expect(rebuiltAnchor).not.toBe(dueDateElement);
    expect(picker._dueDateElement).toBe(rebuiltAnchor);
    expect(document.contains(picker._dueDateElement)).toBe(true);
    expect(document.querySelector('.inline-date-picker')).toBe(picker);

    // Re-anchoring must not rebuild the calendar: replacing it mid-change
    // would swap out the time input and drop keyboard focus.
    expect(picker.querySelector('.inline-due-time')).toBe(timeInput);
    expect(document.activeElement).toBe(timeInput);
  });
});

describe('Due-date highlight lands on the live chip after re-render (issue #1203)', () => {
  let previousPrefersReducedMotion;

  beforeEach(() => {
    previousPrefersReducedMotion = window.prefersReducedMotion;
    window.prefersReducedMotion = () => false;
  });

  afterEach(() => {
    if (previousPrefersReducedMotion === undefined) {
      delete window.prefersReducedMotion;
    } else {
      window.prefersReducedMotion = previousPrefersReducedMotion;
    }
  });

  function openPickerForDueDate() {
    addTodo('Pay rent', { dueDate: '2026-01-31' });
    renderTodos();

    const dueDateElement = document.querySelector('.todo-due-date.clickable');
    expect(dueDateElement).not.toBeNull();
    dueDateElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const picker = document.querySelector('.inline-date-picker');
    expect(picker).not.toBeNull();
    return { dueDateElement, picker, todoId: picker.dataset.todoId };
  }

  function expectLiveChipFlashed(dueDateElement, todoId, toastText) {
    const liveChip = document.querySelector(`.todo-due-date[data-todo-id="${todoId}"]`);
    expect(liveChip).not.toBeNull();
    expect(liveChip).not.toBe(dueDateElement);
    expect(liveChip.style.transform).toBe('scale(1.05)');
    expect(liveChip.style.backgroundColor).toBe('rgba(33, 150, 243, 0.3)');

    // The discarded node must stay unstyled so the 300 ms cleanup timer
    // only ever targets the live chip.
    expect(dueDateElement.style.transform).toBe('');
    expect(dueDateElement.style.backgroundColor).toBe('');
    expect(document.contains(dueDateElement)).toBe(false);

    expect(document.querySelector('.toast-notification')?.textContent).toContain(toastText);
  }

  it('flashes the rebuilt chip on a time-only edit', () => {
    const { dueDateElement, picker, todoId } = openPickerForDueDate();

    const timeInput = picker.querySelector('.inline-due-time');
    expect(timeInput).not.toBeNull();
    timeInput.value = '15:30';
    timeInput.dispatchEvent(new Event('change', { bubbles: true }));

    expectLiveChipFlashed(dueDateElement, todoId, 'Due date updated to');
  });

  it('flashes the rebuilt chip when a calendar day is picked', () => {
    const { dueDateElement, picker, todoId } = openPickerForDueDate();

    const day = picker.querySelector('.calendar-day[data-date="2026-01-15"]');
    expect(day).not.toBeNull();
    day.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expectLiveChipFlashed(dueDateElement, todoId, 'Due date updated to');
  });

  it('flashes the rebuilt chip when the date is cleared', () => {
    const { dueDateElement, picker, todoId } = openPickerForDueDate();

    picker.querySelector('.inline-clear-date').dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expectLiveChipFlashed(dueDateElement, todoId, 'Due date cleared');
  });
});

describe('Custom date picker open/close (issue #810)', () => {
  const pickerIds = [
    'date-picker-trigger', 'selected-date-text', 'todo-due-date', 'todo-due-time',
    'custom-calendar', 'calendar-month', 'calendar-year', 'calendar-days',
    'prev-month', 'next-month', 'clear-date', 'today-date'
  ];
  let removedStubs = [];
  let pickerWrapper = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15)); // Sep 15, 2026

    // Swap the flat setup.js stubs for a nested tree mirroring New-Tab.html so
    // trigger/calendar containment behaves like the real page (issue #810).
    removedStubs = pickerIds
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    removedStubs.forEach((el) => el.remove());

    pickerWrapper = document.createElement('div');
    pickerWrapper.className = 'custom-date-picker';
    pickerWrapper.innerHTML = `
      <button type="button" id="date-picker-trigger" class="date-picker-trigger">
        <span id="selected-date-text">Due Date</span>
      </button>
      <input type="hidden" id="todo-due-date" />
      <div id="custom-calendar" class="custom-calendar">
        <button type="button" id="prev-month"></button>
        <span id="calendar-month"></span>
        <span id="calendar-year"></span>
        <button type="button" id="next-month"></button>
        <div id="calendar-days"></div>
        <button type="button" id="clear-date">Clear</button>
        <button type="button" id="today-date">Today</button>
      </div>
      <input type="time" id="todo-due-time" disabled />
    `;
    document.body.appendChild(pickerWrapper);
    window.initCustomDatePicker();
  });

  afterEach(() => {
    pickerWrapper?.remove();
    pickerWrapper = null;
    removedStubs.forEach((el) => document.body.appendChild(el));
    removedStubs = [];
    vi.useRealTimers();
  });

  const getTrigger = () => document.getElementById('date-picker-trigger');
  const getCalendar = () => document.getElementById('custom-calendar');
  const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  it('clicking the due-date trigger opens the calendar and a second click closes it', () => {
    const trigger = getTrigger();
    const calendar = getCalendar();

    click(trigger);
    expect(calendar.classList.contains('visible')).toBe(true);
    expect(trigger.classList.contains('selected')).toBe(true);
    expect(document.getElementById('calendar-month').textContent).toBe('September');
    expect(document.querySelectorAll('#calendar-days .calendar-day')).toHaveLength(42);

    click(trigger);
    expect(calendar.classList.contains('visible')).toBe(false);
    expect(trigger.classList.contains('selected')).toBe(false);
  });

  it('Enter and Space on the trigger are not intercepted before native activation', () => {
    const trigger = getTrigger();
    const calendar = getCalendar();

    ['Enter', ' '].forEach((key) => {
      const keyEvent = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      trigger.dispatchEvent(keyEvent);
      expect(keyEvent.defaultPrevented).toBe(false);
    });

    // jsdom does not synthesize click from key activation; simulate the
    // browser's native button activation that would follow.
    click(trigger);
    expect(calendar.classList.contains('visible')).toBe(true);
  });

  it('selecting a day writes YYYY-MM-DD to the hidden input, updates the label, and closes', () => {
    click(getTrigger());

    const day = Array.from(document.querySelectorAll('#calendar-days .calendar-day'))
      .find((el) => !el.classList.contains('other-month') && el.textContent === '15');
    expect(day).toBeTruthy();
    click(day);

    expect(document.getElementById('todo-due-date').value).toBe('2026-09-15');
    expect(document.getElementById('selected-date-text').textContent).toContain('Sep');
    expect(getCalendar().classList.contains('visible')).toBe(false);
  });

  it('Today and Clear buttons set and reset the due date', () => {
    click(getTrigger());
    click(document.getElementById('today-date'));
    expect(document.getElementById('todo-due-date').value).toBe('2026-09-15');
    expect(getCalendar().classList.contains('visible')).toBe(false);

    click(getTrigger());
    click(document.getElementById('clear-date'));
    expect(document.getElementById('todo-due-date').value).toBe('');
    expect(document.getElementById('selected-date-text').textContent).toBe('Due Date');
    expect(getCalendar().classList.contains('visible')).toBe(false);
  });

  it('calendar stays open on inside clicks and closes on outside clicks', () => {
    const calendar = getCalendar();

    click(getTrigger());
    expect(calendar.classList.contains('visible')).toBe(true);

    click(calendar);
    expect(calendar.classList.contains('visible')).toBe(true);

    click(document.body);
    expect(calendar.classList.contains('visible')).toBe(false);
  });

  it('malformed stored dueDate no longer blocks initTodo or the picker', () => {
    localStorage.setItem('todos', JSON.stringify([
      { id: 'num', text: 'Numeric date', completed: false, dueDate: 20261015, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'slash', text: 'Slash date', completed: false, dueDate: '12/31/2026', dueTime: '09:00', createdAt: '2026-01-01T00:00:00.000Z' }
    ]));

    // Before the fix this threw inside renderTodos -> isOverdue ->
    // parseLocalDate and aborted initTodoModule before the picker was bound.
    expect(() => initTodo()).not.toThrow();

    const stored = loadTodos();
    expect(stored).toHaveLength(2);
    expect(stored[0].dueDate).toBeNull();
    expect(stored[1].dueDate).toBeNull();
    expect(stored[1].dueTime).toBeNull();

    // The trigger still works after a dirty-data init.
    click(getTrigger());
    expect(getCalendar().classList.contains('visible')).toBe(true);
  });

  it('drops calendar-invalid stored due dates during migration but keeps real ones', () => {
    localStorage.setItem('todos', JSON.stringify([
      { id: 'feb31', text: 'Impossible date', completed: false, dueDate: '2026-02-31', dueTime: '09:00', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'month13', text: 'Bad month', completed: false, dueDate: '2026-13-01', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'leap', text: 'Leap day', completed: false, dueDate: '2028-02-29', dueTime: '10:30', createdAt: '2026-01-01T00:00:00.000Z' }
    ]));

    expect(() => initTodo()).not.toThrow();

    const stored = loadTodos();
    const byId = Object.fromEntries(stored.map((todo) => [todo.id, todo]));
    expect(byId.feb31.dueDate).toBeNull();
    expect(byId.feb31.dueTime).toBeNull();
    expect(byId.month13.dueDate).toBeNull();
    expect(byId.leap.dueDate).toBe('2028-02-29');
    expect(byId.leap.dueTime).toBe('10:30');
  });
});

describe('Due-todo markers in the date pickers (issue #1195)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15)); // Sep 15, 2026
    window.initCustomDatePicker();
  });

  afterEach(() => {
    window.destroyCustomDatePicker();
    vi.useRealTimers();
  });

  const getTrigger = () => document.getElementById('date-picker-trigger');
  const getCalendar = () => document.getElementById('custom-calendar');
  const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const findMainDay = (dayNumber) =>
    Array.from(document.querySelectorAll('#calendar-days .calendar-day'))
      .find((el) => !el.classList.contains('other-month') && el.textContent === String(dayNumber));
  const findTodo = (text) => loadTodos().find((todo) => todo.text === text);

  it('marks incomplete due todos in the add-bar picker and refreshes while open', () => {
    addTodo('Draft report', { dueDate: '2026-09-17' });
    addTodo('Review report', { dueDate: '2026-09-17' });
    addTodo('File report', { dueDate: '2026-09-17' });
    toggleTodo(findTodo('File report').id);
    renderTodos();

    click(getTrigger());
    expect(getCalendar().classList.contains('visible')).toBe(true);

    const day = findMainDay(17);
    expect(day).toBeTruthy();
    expect(day.getAttribute('data-due-count')).toBe('2');
    expect(day.querySelector('.calendar-day-due')).not.toBeNull();
    expect(day.textContent).toBe('17');

    const markerlessDay = findMainDay(20);
    expect(markerlessDay.hasAttribute('data-due-count')).toBe(false);
    expect(markerlessDay.querySelector('.calendar-day-due')).toBeNull();

    toggleTodo(findTodo('Draft report').id);
    expect(findMainDay(17).getAttribute('data-due-count')).toBe('1');

    toggleTodo(findTodo('Review report').id);
    const clearedDay = findMainDay(17);
    expect(clearedDay.hasAttribute('data-due-count')).toBe(false);
    expect(clearedDay.querySelector('.calendar-day-due')).toBeNull();
    expect(getCalendar().classList.contains('visible')).toBe(true);
  });

  it('marks incomplete due todos in the inline picker and clears markers as they complete', () => {
    addTodo('Draft invoice', { dueDate: '2026-09-17' });
    addTodo('Send invoice', { dueDate: '2026-09-17' });
    addTodo('File invoice', { dueDate: '2026-09-17' });
    toggleTodo(findTodo('File invoice').id);
    renderTodos();

    const dueDateElement = document.querySelector('.todo-due-date.clickable');
    expect(dueDateElement).not.toBeNull();
    dueDateElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const picker = document.querySelector('.inline-date-picker');
    expect(picker).not.toBeNull();
    expect(picker.querySelector('.inline-calendar-month').textContent).toBe('September');

    const day = () => picker.querySelector('.calendar-day[data-date="2026-09-17"]');
    expect(day().getAttribute('data-due-count')).toBe('2');
    expect(day().querySelector('.calendar-day-due')).not.toBeNull();
    expect(day().textContent).toBe('17');

    const markerlessDay = picker.querySelector('.calendar-day[data-date="2026-09-20"]');
    expect(markerlessDay.hasAttribute('data-due-count')).toBe(false);
    expect(markerlessDay.querySelector('.calendar-day-due')).toBeNull();

    toggleTodo(findTodo('Draft invoice').id);
    expect(day().getAttribute('data-due-count')).toBe('1');

    toggleTodo(findTodo('Send invoice').id);
    expect(day().hasAttribute('data-due-count')).toBe(false);
    expect(day().querySelector('.calendar-day-due')).toBeNull();
  });
});

describe('Todo storage bridge write failures', () => {
  const SAVE_ERROR_MESSAGE = 'Failed to save todo changes. Your last action was not saved.';

  let restoreStorageSet = null;
  let warnSpy = null;

  function failWritesFor(key, mode = 'sync') {
    restoreStorageSet = failStorageWritesFor(key, mode);
  }

  afterEach(async () => {
    await flushDeferredFailureSync();
    if (restoreStorageSet) {
      restoreStorageSet();
      restoreStorageSet = null;
    }
    if (warnSpy) {
      warnSpy.mockRestore();
      warnSpy = null;
    }
  });

  it('saveTodos reports a synchronously rejected bridge write as a failure', () => {
    addTodo('Keep me');
    failWritesFor('todos', 'sync');
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(saveTodos([{ id: 'rejected', text: 'Rejected' }])).toBe(false);
    expect(loadTodos().map((todo) => todo.text)).toEqual(['Keep me']);
  });

  it('rolls back and toasts once when a rejected write also dispatches the error event', async () => {
    addTodo('Keep me');
    failWritesFor('todos', 'sync');
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const todoId = loadTodos()[0].id;
    deleteTodo(todoId);

    const toast = document.querySelector('.toast-notification');
    expect(toast?.textContent).toContain(SAVE_ERROR_MESSAGE);
    expect(document.querySelectorAll('.todo-item')).toHaveLength(1);

    await flushDeferredFailureSync();

    expect(document.querySelector('.toast-notification')).toBe(toast);
    expect(document.querySelectorAll('.todo-item')).toHaveLength(1);
    expect(loadTodos().map((todo) => todo.text)).toEqual(['Keep me']);
  });

  it('reverts in-memory todos and toasts when an async bridge write fails', async () => {
    addTodo('First');
    failWritesFor('todos', 'async');
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    addTodo('Ghost');
    expect(document.querySelectorAll('.todo-item')).toHaveLength(2);
    expect(loadTodos()).toHaveLength(2);

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    expect(loadTodos().map((todo) => todo.text)).toEqual(['First']);
    expect(document.querySelectorAll('.todo-item')).toHaveLength(1);
    expect(document.querySelector('.todo-text')?.textContent).toBe('First');
    expect(document.querySelector('.toast-notification')?.textContent).toContain(SAVE_ERROR_MESSAGE);
  });
});

describe('Todo sort preference reports rejected writes (#1167)', () => {
  const SAVE_ERROR_MESSAGE = 'Failed to save this setting. Your last action was not saved.';

  let restoreStorageSet = null;
  let warnSpy = null;
  let originalShowToast = null;

  beforeEach(() => {
    localStorage.setItem('todoSortOrder', 'due');
    initTodo();
    // Stub the toast provider so both the sync path (handleTodoSortChange)
    // and the async resync path can be counted precisely; the real toast
    // replaces the visible node, so DOM counting cannot detect a second call.
    originalShowToast = window.showToast;
    window.showToast = vi.fn();
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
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
    window.showToast = originalShowToast;
    originalShowToast = null;
  });

  function changeSort(value) {
    const select = document.getElementById('todo-sort-select');
    select.value = value;
    select.dispatchEvent(new Event('change'));
    return select;
  }

  it('keeps the stored value, restores the select, and toasts once on a sync rejection', async () => {
    restoreStorageSet = failStorageWritesFor('todoSortOrder', 'sync');

    const select = changeSort('manual');

    expect(localStorage.getItem('todoSortOrder')).toBe('due');
    expect(select.value).toBe('due');
    expect(getTodoSort()).toBe('due');
    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error');

    // The bridge also dispatched storageBridgeWriteError; the desync check
    // must not report the already-restored select a second time.
    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('todoSortOrder')).toBe('due');
    expect(select.value).toBe('due');
    expect(getTodoSort()).toBe('due');
  });

  it('normalizes an unsupported stored sort so the deferred check stays silent', async () => {
    // An invalid legacy entry would otherwise compare as a mismatch after
    // resyncTodoSort restores the default, toasting the same failure twice.
    localStorage.setItem('todoSortOrder', 'bogus');
    restoreStorageSet = failStorageWritesFor('todoSortOrder', 'sync');

    const select = changeSort('manual');

    expect(localStorage.getItem('todoSortOrder')).toBe('bogus');
    expect(select.value).toBe('due');
    expect(getTodoSort()).toBe('due');
    expect(window.showToast).toHaveBeenCalledTimes(1);

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(select.value).toBe('due');
    expect(getTodoSort()).toBe('due');
  });

  it('persists an accepted sort write without toasting', async () => {
    const select = changeSort('manual');

    expect(localStorage.getItem('todoSortOrder')).toBe('manual');
    expect(select.value).toBe('manual');
    expect(getTodoSort()).toBe('manual');

    await flushDeferredFailureSync();

    expect(window.showToast).not.toHaveBeenCalled();
  });

  it('resyncs the select, repaints the list, and toasts once after an async lastError rollback', async () => {
    // Seed todos whose manual order differs from their due-date order so the
    // rollback must repaint the list, not just the selector (#1167).
    localStorage.setItem('todos', JSON.stringify([
      { id: 'later', text: 'Later due', completed: false, createdAt: '2026-01-01T00:00:00.000Z', dueDate: '2026-12-31', order: 0 },
      { id: 'sooner', text: 'Sooner due', completed: false, createdAt: '2026-01-02T00:00:00.000Z', dueDate: '2026-01-05', order: 1 }
    ]));
    initTodo();

    const renderedTexts = () => [...document.querySelectorAll('.todo-item .todo-text')]
      .map((el) => el.textContent);

    // The stored sort is `due`, so the list starts in due-date order.
    expect(renderedTexts()).toEqual(['Sooner due', 'Later due']);

    restoreStorageSet = failStorageWritesFor('todoSortOrder', 'async');

    const select = changeSort('manual');

    // The bridge accepted the write optimistically; the failure only arrives
    // through runtime.lastError in the chrome.storage callback.
    expect(localStorage.getItem('todoSortOrder')).toBe('manual');
    expect(select.value).toBe('manual');
    expect(getTodoSort()).toBe('manual');
    expect(window.showToast).not.toHaveBeenCalled();
    // Optimistic manual order: insertion order, not due dates.
    expect(renderedTexts()).toEqual(['Later due', 'Sooner due']);

    await flushDeferredFailureSync();
    await flushDeferredFailureSync();

    expect(localStorage.getItem('todoSortOrder')).toBe('due');
    expect(select.value).toBe('due');
    expect(getTodoSort()).toBe('due');
    // Without applyFilters() in resyncTodoSort the rows would stay in the
    // rejected manual order even though the selector recovered.
    expect(renderedTexts()).toEqual(['Sooner due', 'Later due']);
    expect(window.showToast).toHaveBeenCalledTimes(1);
    expect(window.showToast).toHaveBeenCalledWith(SAVE_ERROR_MESSAGE, 'error');
  });
});

describe('Todo import refresh (issue #824)', () => {
  it('reloadTodosState re-reads storage and re-renders without re-binding listeners', () => {
    addTodo('Existing todo');
    expect(document.querySelectorAll('.todo-item')).toHaveLength(1);

    // Simulate a settings import replacing the stored list.
    localStorage.setItem('todos', JSON.stringify([
      { id: 'imported-1', text: 'Imported todo', completed: false, createdAt: '2026-01-01T00:00:00.000Z' }
    ]));

    const addBtn = document.getElementById('add-todo-btn');
    const input = document.getElementById('todo-input');
    const btnSpy = vi.spyOn(addBtn, 'addEventListener');
    const inputSpy = vi.spyOn(input, 'addEventListener');

    reloadTodosState();

    // The refresh must not re-bind listeners the way initTodo does.
    expect(btnSpy).not.toHaveBeenCalled();
    expect(inputSpy).not.toHaveBeenCalled();
    btnSpy.mockRestore();
    inputSpy.mockRestore();

    expect(loadTodos()).toHaveLength(1);
    expect(document.querySelectorAll('.todo-item')).toHaveLength(1);
    expect(document.querySelector('.todo-text')?.textContent).toBe('Imported todo');
    // applyFilters() also refreshes the derived filter counts.
    expect(document.getElementById('badge-all').textContent).toBe('1');

    // The add button still creates exactly one todo per click.
    document.getElementById('todo-input').value = 'After reload';
    document.getElementById('add-todo-btn').click();
    expect(loadTodos()).toHaveLength(2);
    expect(document.querySelectorAll('.todo-item')).toHaveLength(2);
  });

  it('reloadTodosState migrates imported todos missing legacy fields', () => {
    localStorage.setItem('todos', JSON.stringify([
      { id: 'legacy', text: 'Legacy todo', completed: true, createdAt: '2026-01-01T00:00:00.000Z' }
    ]));

    reloadTodosState();

    const stored = loadTodos();
    expect(stored[0].completedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(stored[0].recurrence).toBeNull();
    expect(stored[0].dueTime).toBeNull();
  });

  it('reloadTodosState re-reads the imported sort preference and syncs the selector', () => {
    addTodo('Existing todo');
    setTodoSort('due');
    expect(getTodoSort()).toBe('due');

    // Simulate a settings import replacing the stored sort preference.
    localStorage.setItem('todoSortOrder', 'priority');
    reloadTodosState();

    expect(getTodoSort()).toBe('priority');
    expect(document.getElementById('todo-sort-select').value).toBe('priority');
    // The refresh must not rewrite the value the import just persisted.
    expect(localStorage.getItem('todoSortOrder')).toBe('priority');
  });
});

describe('Todo multi-select and bulk actions (issue #942)', () => {
  function itemFor(text) {
    return [...document.querySelectorAll('.todo-item')]
      .find(li => li.querySelector('.todo-text')?.textContent === text) || null;
  }

  function clickSelection(target, init = {}) {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
  }

  function clickCheckbox(text, init = {}) {
    const box = itemFor(text)?.querySelector('.todo-select');
    expect(box, `checkbox for "${text}"`).not.toBeNull();
    clickSelection(box, init);
    return box;
  }

  function bulkBar() {
    return document.getElementById('bulk-actions');
  }

  function todoWriteCalls(spy) {
    return spy.mock.calls.filter(call => call[0] === 'todos');
  }

  it('renders a selection checkbox per row and keeps the bar hidden while nothing is selected', () => {
    addTodo('One');
    addTodo('Two');

    const boxes = document.querySelectorAll('.todo-select');
    expect(boxes).toHaveLength(2);
    expect(boxes[0].getAttribute('aria-label')).toBe('Select todo: One');
    expect(boxes[0].type).toBe('checkbox');
    expect(bulkBar().classList.contains('active')).toBe(false);
    expect(document.getElementById('selected-count').textContent).toBe('');
  });

  it('checkbox clicks toggle selection, update the count and mark the row', () => {
    addTodo('One');
    addTodo('Two');

    clickCheckbox('One');

    expect(selectedIds.size).toBe(1);
    expect(bulkBar().classList.contains('active')).toBe(true);
    expect(document.getElementById('selected-count').textContent).toBe('1 selected');
    expect(itemFor('One').classList.contains('selected')).toBe(true);
    expect(itemFor('One').querySelector('.todo-select').checked).toBe(true);
    expect(itemFor('Two').classList.contains('selected')).toBe(false);

    clickCheckbox('Two');
    expect(selectedIds.size).toBe(2);
    expect(document.getElementById('selected-count').textContent).toBe('2 selected');

    // Clicking a selected row again deselects it and hides the bar.
    clickCheckbox('Two');
    expect(selectedIds.has(loadTodos().find(t => t.text === 'Two').id)).toBe(false);
    clickCheckbox('One');
    expect(selectedIds.size).toBe(0);
    expect(bulkBar().classList.contains('active')).toBe(false);
    expect(document.getElementById('selected-count').textContent).toBe('');
  });

  it('ctrl-click toggles a row and shift-click selects a range in filtered order', () => {
    addTodo('One');
    addTodo('Two');
    addTodo('Three');
    const [idOne, idTwo, idThree] = loadTodos().map(todo => todo.id);

    clickCheckbox('One');
    clickCheckbox('Three', { shiftKey: true });

    expect([...selectedIds].sort()).toEqual([idOne, idTwo, idThree].sort());
    expect(document.getElementById('selected-count').textContent).toBe('3 selected');

    clickCheckbox('Two', { ctrlKey: true });
    expect(selectedIds.has(idTwo)).toBe(false);
    expect(selectedIds.has(idOne)).toBe(true);
    expect(selectedIds.has(idThree)).toBe(true);

    clickCheckbox('Two', { metaKey: true });
    expect(selectedIds.has(idTwo)).toBe(true);
  });

  it('ctrl-click on the row body selects without activating the row controls', () => {
    addTodo('One');
    addTodo('Two');
    const idOne = loadTodos().find(todo => todo.text === 'One').id;

    clickSelection(itemFor('One').querySelector('.todo-content'), { ctrlKey: true });

    expect(selectedIds.has(idOne)).toBe(true);
    expect(bulkBar().classList.contains('active')).toBe(true);

    // A plain click on the row body must not select.
    clickSelection(itemFor('Two').querySelector('.todo-content'));
    expect(selectedIds.size).toBe(1);
  });

  it('bulk complete marks every selected todo in one write and persists across a reload', () => {
    addTodo('One');
    addTodo('Two');
    addTodo('Three');
    const idThree = loadTodos().find(todo => todo.text === 'Three').id;

    clickCheckbox('One');
    clickCheckbox('Two', { ctrlKey: true });

    const setItemSpy = vi.spyOn(localStorage, 'setItem');
    document.getElementById('bulk-complete').click();
    const writes = todoWriteCalls(setItemSpy);
    setItemSpy.mockRestore();
    expect(writes).toHaveLength(1);

    const stored = loadTodos();
    expect(stored.filter(todo => todo.completed).map(todo => todo.text).sort()).toEqual(['One', 'Two']);
    expect(stored.find(todo => todo.text === 'Three').completed).toBe(false);
    expect(selectedIds.size).toBe(0);
    expect(bulkBar().classList.contains('active')).toBe(false);

    // A reload re-reads storage and still shows the completed rows.
    initTodo();
    expect(document.querySelectorAll('.todo-item.completed')).toHaveLength(2);
    expect(loadTodos().find(todo => todo.id === idThree).completed).toBe(false);
  });

  it('bulk delete removes every selected todo in one write and persists across a reload', () => {
    addTodo('One');
    addTodo('Two');
    addTodo('Three');

    clickCheckbox('One');
    clickCheckbox('Three', { ctrlKey: true });

    const setItemSpy = vi.spyOn(localStorage, 'setItem');
    document.getElementById('bulk-delete').click();
    const writes = todoWriteCalls(setItemSpy);
    setItemSpy.mockRestore();
    expect(writes).toHaveLength(1);

    expect(loadTodos().map(todo => todo.text)).toEqual(['Two']);
    expect(document.querySelectorAll('.todo-item')).toHaveLength(1);
    expect(selectedIds.size).toBe(0);
    expect(bulkBar().classList.contains('active')).toBe(false);

    initTodo();
    expect(loadTodos().map(todo => todo.text)).toEqual(['Two']);
    expect(document.getElementById('selected-count').textContent).toBe('');
  });

  it('changing the filter clears the selection and hides the bar', () => {
    addTodo('One');
    addTodo('Two');

    clickCheckbox('One');
    expect(selectedIds.size).toBe(1);

    const pill = document.createElement('button');
    pill.className = 'filter-pill';
    pill.dataset.filter = 'pending';
    handleFilterPillClick({ target: pill });

    expect(selectedIds.size).toBe(0);
    expect(bulkBar().classList.contains('active')).toBe(false);
    expect(document.getElementById('selected-count').textContent).toBe('');
    expect(itemFor('One').classList.contains('selected')).toBe(false);

    currentFilters.status = 'all';
  });

  it('drops a selected row from the selection when it is deleted individually', () => {
    addTodo('One');
    addTodo('Two');
    const idOne = loadTodos().find(todo => todo.text === 'One').id;

    clickCheckbox('One');
    expect(selectedIds.size).toBe(1);

    deleteTodo(idOne);

    expect(selectedIds.size).toBe(0);
    expect(bulkBar().classList.contains('active')).toBe(false);
    expect(document.querySelectorAll('.todo-item')).toHaveLength(1);
  });

  it('bulk delete rolls back and toasts when the save fails', () => {
    addTodo('One');
    addTodo('Two');
    clickCheckbox('One');

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      bulkDeleteSelected();

      expect(loadTodos()).toHaveLength(2);
      expect(document.querySelectorAll('.todo-item')).toHaveLength(2);
      expect(selectedIds.size).toBe(1);
      expect(bulkBar().classList.contains('active')).toBe(true);
      expect(document.querySelector('.toast-notification')?.textContent).toContain('Failed to save todo changes');
    } finally {
      setItemSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('bulk complete with an empty selection is a no-op', () => {
    addTodo('One');
    const setItemSpy = vi.spyOn(localStorage, 'setItem');

    bulkCompleteSelected();

    expect(todoWriteCalls(setItemSpy)).toHaveLength(0);
    expect(loadTodos()[0].completed).toBe(false);
    setItemSpy.mockRestore();
  });
});

describe('Todo delete undo (issue #1135)', () => {
  beforeEach(() => {
    // The suite-wide filters/search/selection are memory-only and earlier
    // blocks leave them behind; start each undo case from a clean view.
    currentFilters.status = 'all';
    currentFilters.priority = 'all';
    setTodoSearchQuery('');
    clearTodoSelection();
  });

  function undoToastAction() {
    return document.querySelector('.toast-notification .toast-action');
  }

  it('deleteTodo shows an Undo toast that restores the todo at its former index', () => {
    addTodo('One');
    addTodo('Two', { dueDate: '2026-12-31', priority: 'high', recurrence: 'weekly', dueTime: '09:30' });
    addTodo('Three');
    const targetId = loadTodos().find(todo => todo.text === 'Two').id;
    addSubtask(targetId, 'Step one');
    const storedTarget = loadTodos().find(todo => todo.text === 'Two');

    const showToastSpy = vi.spyOn(window, 'showToast');
    try {
      deleteTodo(storedTarget.id);

      const toast = document.querySelector('.toast-notification');
      expect(toast).not.toBeNull();
      expect(toast.classList.contains('toast-info')).toBe(true);
      expect(toast.textContent).toContain('Todo deleted.');
      expect(showToastSpy).toHaveBeenCalledWith(
        'Todo deleted.',
        'info',
        expect.objectContaining({
          duration: 8000,
          action: expect.objectContaining({ label: 'Undo' })
        })
      );

      const action = toast.querySelector('.toast-action');
      expect(action).not.toBeNull();
      expect(action.textContent).toBe('Undo');
      expect(loadTodos().map(todo => todo.text)).toEqual(['One', 'Three']);

      action.click();

      const restored = loadTodos();
      expect(restored.map(todo => todo.text)).toEqual(['One', 'Two', 'Three']);
      expect(restored[1]).toEqual(expect.objectContaining({
        id: storedTarget.id,
        text: 'Two',
        priority: 'high',
        dueDate: '2026-12-31',
        dueTime: '09:30',
        recurrence: 'weekly',
        order: storedTarget.order
      }));
      expect(restored[1].subtasks).toHaveLength(1);
      expect(restored[1].subtasks[0].text).toBe('Step one');
      expect(document.querySelectorAll('.todo-item')).toHaveLength(3);
      // The action dismisses its own toast.
      expect(document.querySelector('.toast-notification')).toBeNull();
    } finally {
      showToastSpy.mockRestore();
    }
  });

  it('bulk delete keeps the removed todos as one undoable group', () => {
    addTodo('One');
    addTodo('Two');
    addTodo('Three');
    const [idOne, , idThree] = loadTodos().map(todo => todo.id);

    selectedIds.add(idOne);
    selectedIds.add(idThree);
    bulkDeleteSelected();

    expect(loadTodos().map(todo => todo.text)).toEqual(['Two']);
    expect(selectedIds.size).toBe(0);
    const toast = document.querySelector('.toast-notification');
    expect(toast).not.toBeNull();
    expect(toast.textContent).toContain('2 todos deleted.');

    const action = undoToastAction();
    expect(action).not.toBeNull();
    action.click();

    expect(loadTodos().map(todo => todo.text)).toEqual(['One', 'Two', 'Three']);
    expect(document.querySelectorAll('.todo-item')).toHaveLength(3);
  });

  it('lets the undo window lapse so the todo stays deleted', () => {
    vi.useFakeTimers();
    try {
      addTodo('Delete me');
      const id = loadTodos()[0].id;

      deleteTodo(id);
      const action = undoToastAction();
      expect(action).not.toBeNull();

      vi.advanceTimersByTime(8000);

      action.click();

      expect(loadTodos()).toHaveLength(0);
      expect(document.querySelectorAll('.todo-item')).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed save during undo shows only the error toast and never restores twice', () => {
    addTodo('One');
    addTodo('Two');
    const id = loadTodos().find(todo => todo.text === 'One').id;

    deleteTodo(id);
    const action = undoToastAction();
    expect(action).not.toBeNull();

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      action.click();

      // The failed restore rolls back to the post-delete list and re-uses the
      // error toast, which keeps an Undo action so the restore can be retried.
      expect(loadTodos().map(todo => todo.text)).toEqual(['Two']);
      const toast = document.querySelector('.toast-notification');
      expect(toast?.textContent).toContain('Failed to save todo changes');
      expect(toast?.querySelector('.toast-action')).not.toBeNull();
      expect(document.querySelectorAll('.toast-notification')).toHaveLength(1);
    } finally {
      setItemSpy.mockRestore();
      warnSpy.mockRestore();
    }

    // The retry offered by the error toast restores the group once storage
    // recovers; the successful restore consumes the slot.
    undoToastAction().click();
    expect(loadTodos().map(todo => todo.text)).toEqual(['One', 'Two']);
    expect(undoToastAction()).toBeNull();
  });

  it('a rejected restore keeps Undo armed so a retry succeeds after storage recovers', () => {
    addTodo('One');
    addTodo('Two');
    const id = loadTodos().find(todo => todo.text === 'One').id;

    deleteTodo(id);

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockReturnValue(false);
    try {
      undoToastAction().click();
      expect(loadTodos().map(todo => todo.text)).toEqual(['Two']);
      expect(document.querySelector('.toast-notification')?.textContent)
        .toContain('Failed to save todo changes');
    } finally {
      setItemSpy.mockRestore();
    }

    undoToastAction().click();
    expect(loadTodos().map(todo => todo.text)).toEqual(['One', 'Two']);
    expect(undoToastAction()).toBeNull();
  });

  it('an async-rejected restore re-arms Undo so the retry restores the todo', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    addTodo('One');
    addTodo('Two');
    const id = loadTodos().find(todo => todo.text === 'One').id;

    deleteTodo(id);

    const restoreWrites = failStorageWritesFor('todos', 'async');
    try {
      undoToastAction().click();
      // The optimistic write is accepted, so the restore looks successful until
      // the bridge reports the rejection through runtime.lastError.
      expect(loadTodos().map(todo => todo.text)).toEqual(['One', 'Two']);

      await flushDeferredFailureSync();
      await flushDeferredFailureSync();

      expect(loadTodos().map(todo => todo.text)).toEqual(['Two']);
      expect(undoToastAction()).not.toBeNull();
    } finally {
      restoreWrites();
      warnSpy.mockRestore();
    }

    undoToastAction().click();
    expect(loadTodos().map(todo => todo.text)).toEqual(['One', 'Two']);
    expect(undoToastAction()).toBeNull();
  });

  it('a failed delete shows only the save error and offers no undo', () => {
    addTodo('One');
    const id = loadTodos()[0].id;

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      deleteTodo(id);

      expect(loadTodos()).toHaveLength(1);
      const toast = document.querySelector('.toast-notification');
      expect(toast?.textContent).toContain('Failed to save todo changes');
      expect(toast?.querySelector('.toast-action')).toBeNull();
    } finally {
      setItemSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('undo re-applies the current filter and re-schedules reminders', () => {
    addTodo('Pending one');
    // Reminder-carrying fields so the re-schedule payload can be checked for
    // more than the message type.
    addTodo('Done one', { dueDate: '2026-12-31', priority: 'medium', recurrence: null, dueTime: '09:30' });
    const doneId = loadTodos().find(todo => todo.text === 'Done one').id;
    toggleTodo(doneId);
    // Attach the recurrence after completion: completing a recurring todo
    // rolls its due date forward and resets completed instead of staying done.
    editTodo(doneId, 'Done one', { priority: 'medium', dueDate: '2026-12-31', recurrence: 'weekly', dueTime: '09:30' });
    currentFilters.status = 'completed';

    try {
      deleteTodo(doneId);
      expect(document.querySelectorAll('.todo-item')).toHaveLength(0);

      const sendMessageSpy = vi.spyOn(chrome.runtime, 'sendMessage');
      try {
        const action = undoToastAction();
        expect(action).not.toBeNull();
        action.click();
        expect(sendMessageSpy).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'syncTodos' })
        );

        // The reminder sync must carry the restored todo itself, reminder
        // fields included, not just the message type.
        const syncCall = sendMessageSpy.mock.calls.find(([message]) => message?.type === 'syncTodos');
        expect(syncCall).toBeDefined();
        const syncedTodos = JSON.parse(syncCall[0].todos);
        expect(syncedTodos.map(todo => todo.text)).toEqual(['Pending one', 'Done one']);
        expect(syncedTodos.find(todo => todo.text === 'Done one')).toEqual(expect.objectContaining({
          completed: true,
          dueDate: '2026-12-31',
          dueTime: '09:30',
          recurrence: 'weekly'
        }));
      } finally {
        sendMessageSpy.mockRestore();
      }

      expect(loadTodos().map(todo => todo.text)).toEqual(['Pending one', 'Done one']);
      // The completed filter is still active, so only the restored row renders.
      expect(document.querySelectorAll('.todo-item')).toHaveLength(1);
      expect(document.querySelector('.todo-text')?.textContent).toBe('Done one');
    } finally {
      currentFilters.status = 'all';
    }
  });

  it('a second delete replaces the previous undo group (last wins)', () => {
    addTodo('First');
    addTodo('Second');
    const [idFirst, idSecond] = loadTodos().map(todo => todo.id);

    deleteTodo(idFirst);
    deleteTodo(idSecond);

    expect(loadTodos()).toHaveLength(0);
    expect(document.querySelectorAll('.toast-notification')).toHaveLength(1);
    const action = undoToastAction();
    expect(action).not.toBeNull();

    action.click();

    expect(loadTodos().map(todo => todo.text)).toEqual(['Second']);
  });

  it('a later notification releases the undo slot along with its toast', () => {
    addTodo('First');
    addTodo('Second');
    const [idFirst] = loadTodos().map(todo => todo.id);

    deleteTodo(idFirst);
    const staleAction = undoToastAction();
    expect(staleAction).not.toBeNull();

    // Any new toast replaces the Undo toast (single-toast model in toast.js).
    window.showToast('Something else happened', 'info');
    expect(document.querySelector('.toast-notification .toast-action')).toBeNull();

    // The detached Undo button can still dispatch its click, but the slot was
    // released with the toast, so nothing restores with no control on screen.
    staleAction.click();
    expect(loadTodos().map(todo => todo.text)).toEqual(['Second']);
  });

  it('keeps the undo slot alive while the toast countdown is paused', () => {
    vi.useFakeTimers();
    const originalVisibilityManager = window.visibilityManager;
    const subscribers = new Set();
    let visible = true;
    window.visibilityManager = {
      get isVisible() {
        return visible;
      },
      onChange(callback) {
        subscribers.add(callback);
        return () => subscribers.delete(callback);
      }
    };

    try {
      addTodo('Delete me');
      deleteTodo(loadTodos()[0].id);
      const action = undoToastAction();
      expect(action).not.toBeNull();

      // The tab hides: the toast pauses its countdown, so the undo window must
      // pause with it instead of lapsing on wall-clock time.
      visible = false;
      subscribers.forEach(callback => callback(false));
      vi.advanceTimersByTime(30000);

      visible = true;
      subscribers.forEach(callback => callback(true));
      action.click();

      expect(loadTodos().map(todo => todo.text)).toEqual(['Delete me']);
      expect(document.querySelectorAll('.todo-item')).toHaveLength(1);
    } finally {
      window.visibilityManager = originalVisibilityManager;
      vi.useRealTimers();
    }
  });

  it('clear completed routes through the same undo slot', () => {
    addTodo('Keep');
    addTodo('Done one', { dueDate: '2026-12-31', priority: 'medium', recurrence: null, dueTime: '09:30' });
    const doneId = loadTodos().find(todo => todo.text === 'Done one').id;
    toggleTodo(doneId);

    clearCompleted();
    document.getElementById('clear-completed-confirm').click();

    expect(loadTodos().map(todo => todo.text)).toEqual(['Keep']);
    const toast = document.querySelector('.toast-notification');
    expect(toast).not.toBeNull();
    expect(toast.textContent).toContain('Todo deleted.');

    const action = undoToastAction();
    expect(action).not.toBeNull();
    action.click();

    expect(loadTodos().map(todo => todo.text)).toEqual(['Keep', 'Done one']);
    expect(loadTodos()[1]).toEqual(expect.objectContaining({
      completed: true,
      dueDate: '2026-12-31',
      dueTime: '09:30'
    }));
  });

  it('clear completed invalidates an earlier delete undo group', () => {
    addTodo('Delete me');
    addTodo('Keep');
    addTodo('Done one');
    const [idDelete] = loadTodos().map(todo => todo.id);
    deleteTodo(idDelete);
    const doneId = loadTodos().find(todo => todo.text === 'Done one').id;
    toggleTodo(doneId);

    clearCompleted();
    document.getElementById('clear-completed-confirm').click();

    // The clear's own Undo replaced the earlier delete's group, so undoing
    // restores only what the clear removed — never the stale group.
    const action = undoToastAction();
    expect(action).not.toBeNull();
    action.click();

    expect(loadTodos().map(todo => todo.text)).toEqual(['Keep', 'Done one']);
  });
});

describe('Todo natural-language due dates (issue #1192)', () => {
  // Reference: Wednesday, November 11, 2026
  const TODAY = new Date(2026, 10, 11);

  let restoreWrites = null;
  let warnSpy = null;

  beforeEach(() => {
    // Fake only Date so setTimeout-based helpers (e.g. flushDeferredFailureSync)
    // still run; full fake timers would hang the afterEach flush.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TODAY);
    // Prior suites may leave the picker bound to detached nodes; re-bind to
    // the live setup.js stubs so selectDate writes the element tests read.
    window.initCustomDatePicker();
    document.getElementById('todo-due-date').value = '';
    document.getElementById('todo-due-time').value = '';
    document.getElementById('todo-input').value = '';
  });

  afterEach(async () => {
    vi.useRealTimers();
    await flushDeferredFailureSync();
    if (restoreWrites) {
      restoreWrites();
      restoreWrites = null;
    }
    if (warnSpy) {
      warnSpy.mockRestore();
      warnSpy = null;
    }
  });

  const submitViaEnter = (text) => {
    const input = document.getElementById('todo-input');
    input.value = text;
    input.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', bubbles: true, cancelable: true }));
  };

  const submitViaButton = (text) => {
    document.getElementById('todo-input').value = text;
    document.getElementById('add-todo-btn').click();
  };

  describe('parseTodoDatePhrase', () => {
    it('keeps text intact when leading whitespace precedes multiple phrases', () => {
      expect(parseTodoDatePhrase('  Call mom tomorrow at 5pm').text).toBe('Call mom');
      expect(parseTodoDatePhrase('   Pay rent tomorrow every friday').text).toBe('Pay rent');
    });

    it('resolves tomorrow and strips only the matched span', () => {
      expect(parseTodoDatePhrase('Pay rent tomorrow')).toEqual({
        text: 'Pay rent',
        dueDate: '2026-11-12'
      });
    });

    it('resolves today, tonight, and next week', () => {
      expect(parseTodoDatePhrase('Submit today').dueDate).toBe('2026-11-11');
      expect(parseTodoDatePhrase('Party tonight').dueDate).toBe('2026-11-11');
      expect(parseTodoDatePhrase('Ship next week')).toEqual({
        text: 'Ship',
        dueDate: '2026-11-18'
      });
    });

    it('resolves bare weekdays to the next occurrence including today', () => {
      // Today is Wednesday
      expect(parseTodoDatePhrase('Standup Wednesday').dueDate).toBe('2026-11-11');
      expect(parseTodoDatePhrase('Report Friday').dueDate).toBe('2026-11-13');
      expect(parseTodoDatePhrase('Retro Monday').dueDate).toBe('2026-11-16');
    });

    it('resolves next + weekday as strictly future', () => {
      expect(parseTodoDatePhrase('Call next Wednesday').dueDate).toBe('2026-11-18');
      expect(parseTodoDatePhrase('Call next Friday').dueDate).toBe('2026-11-13');
      expect(parseTodoDatePhrase('Call next Wednesday').text).toBe('Call');
    });

    it('keeps surrounding words when stripping a mid-phrase match', () => {
      expect(parseTodoDatePhrase('Call mom on Friday')).toEqual({
        text: 'Call mom on',
        dueDate: '2026-11-13'
      });
      expect(parseTodoDatePhrase('Buy milk tomorrow for mom')).toEqual({
        text: 'Buy milk for mom',
        dueDate: '2026-11-12'
      });
    });

    it('resolves ISO, slash, and month-day numeric forms', () => {
      expect(parseTodoDatePhrase('Due 2026-11-15')).toEqual({
        text: 'Due',
        dueDate: '2026-11-15'
      });
      expect(parseTodoDatePhrase('Due 11/15').dueDate).toBe('2026-11-15');
      expect(parseTodoDatePhrase('Due Nov 15').dueDate).toBe('2026-11-15');
      expect(parseTodoDatePhrase('Due 11/15/2027').dueDate).toBe('2027-11-15');
    });

    it('rolls year-less month-day forms forward when already past', () => {
      expect(parseTodoDatePhrase('Due 1/5').dueDate).toBe('2027-01-05');
      expect(parseTodoDatePhrase('Due 12/31').dueDate).toBe('2026-12-31');
    });

    it('is case-insensitive and tolerates possessive forms', () => {
      expect(parseTodoDatePhrase('Pay rent TOMORROW')).toEqual({
        text: 'Pay rent',
        dueDate: '2026-11-12'
      });
      expect(parseTodoDatePhrase('Pay rent tomorrow\'s').dueDate).toBe('2026-11-12');
      expect(parseTodoDatePhrase('Ship by Friday\'s').dueDate).toBe('2026-11-13');
    });

    it('does not strip invalid calendar dates', () => {
      expect(parseTodoDatePhrase('Pay rent 2026-02-31')).toEqual({
        text: 'Pay rent 2026-02-31',
        dueDate: null
      });
      expect(parseTodoDatePhrase('Due 13/45')).toEqual({
        text: 'Due 13/45',
        dueDate: null
      });
    });

    it('parses due times with and without "at" and 24-hour forms', () => {
      expect(parseTodoDatePhrase('Standup tomorrow 9am')).toEqual({
        text: 'Standup',
        dueDate: '2026-11-12',
        dueTime: '09:00'
      });
      expect(parseTodoDatePhrase('Call mom at 5:30 PM today')).toEqual({
        text: 'Call mom',
        dueDate: '2026-11-11',
        dueTime: '17:30'
      });
      expect(parseTodoDatePhrase('Lunch 17:00 tomorrow')).toEqual({
        text: 'Lunch',
        dueDate: '2026-11-12',
        dueTime: '17:00'
      });
      expect(parseTodoDatePhrase('Standup 12am').dueTime).toBe('00:00');
    });

    it('treats a time without a date as due today and rejects invalid times', () => {
      expect(parseTodoDatePhrase('Standup 9am')).toEqual({
        text: 'Standup',
        dueDate: '2026-11-11',
        dueTime: '09:00'
      });
      expect(parseTodoDatePhrase('Run 13pm')).toEqual({
        text: 'Run 13pm',
        dueDate: null
      });
    });

    it('parses every-day, every-week, every-month, and every-weekday recurrence', () => {
      expect(parseTodoDatePhrase('Water plants every friday')).toEqual({
        text: 'Water plants',
        dueDate: '2026-11-13',
        recurrence: 'weekly'
      });
      expect(parseTodoDatePhrase('Stretch every day')).toEqual({
        text: 'Stretch',
        dueDate: '2026-11-11',
        recurrence: 'daily'
      });
      expect(parseTodoDatePhrase('Pay bills every month').recurrence).toBe('monthly');
      expect(parseTodoDatePhrase('Review every week').recurrence).toBe('weekly');
    });

    it('leaves unsupported trailing-year slash dates unchanged', () => {
      expect(parseTodoDatePhrase('Pay 11/15/27')).toEqual({
        text: 'Pay 11/15/27',
        dueDate: null
      });
      expect(parseTodoDatePhrase('Due 3/4/25')).toEqual({
        text: 'Due 3/4/25',
        dueDate: null
      });
    });

    it('rolls Feb 29 forward to the next leap year', () => {
      expect(parseTodoDatePhrase('Due Feb 29').dueDate).toBe('2028-02-29');
      expect(parseTodoDatePhrase('Due 2/29').dueDate).toBe('2028-02-29');
    });

    it('adjusts whitespace only where the phrase was removed', () => {
      expect(parseTodoDatePhrase('Call  mom tomorrow')).toEqual({
        text: 'Call  mom',
        dueDate: '2026-11-12'
      });
      expect(parseTodoDatePhrase('Pay tomorrow  later')).toEqual({
        text: 'Pay later',
        dueDate: '2026-11-12'
      });
    });

    it('leaves no stray space before punctuation', () => {
      expect(parseTodoDatePhrase('Call mom tomorrow.')).toEqual({
        text: 'Call mom.',
        dueDate: '2026-11-12'
      });
      expect(parseTodoDatePhrase('Meeting tomorrow, please')).toEqual({
        text: 'Meeting, please',
        dueDate: '2026-11-12'
      });
    });

    it('returns input unchanged when nothing resolves', () => {
      expect(parseTodoDatePhrase('Plain todo')).toEqual({
        text: 'Plain todo',
        dueDate: null
      });
      expect(parseTodoDatePhrase('tomorrowland trip')).toEqual({
        text: 'tomorrowland trip',
        dueDate: null
      });
      expect(parseTodoDatePhrase('')).toEqual({ text: '', dueDate: null });
    });

    it('keeps text verbatim when the phrase is the entire input', () => {
      expect(parseTodoDatePhrase('tomorrow')).toEqual({
        text: 'tomorrow',
        dueDate: '2026-11-12'
      });
      expect(parseTodoDatePhrase('next week')).toEqual({
        text: 'next week',
        dueDate: '2026-11-18'
      });
    });
  });

  describe('add-todo handlers', () => {
    it('Enter strips the phrase and stores the resolved due date', () => {
      submitViaEnter('Pay rent tomorrow');

      const stored = loadTodos();
      expect(stored).toHaveLength(1);
      expect(stored[0].text).toBe('Pay rent');
      expect(stored[0].dueDate).toBe('2026-11-12');
      expect(document.getElementById('todo-input').value).toBe('');
    });

    it('stores due time and recurrence from phrases typed in the add bar', () => {
      submitViaEnter('Standup every friday 9am');

      const stored = loadTodos();
      expect(stored).toHaveLength(1);
      expect(stored[0].text).toBe('Standup');
      expect(stored[0].dueDate).toBe('2026-11-13');
      expect(stored[0].dueTime).toBe('09:00');
      expect(stored[0].recurrence).toBe('weekly');
    });

    it('the add button resolves phrases the same way as Enter', () => {
      submitViaButton('Submit report next week');

      const stored = loadTodos();
      expect(stored).toHaveLength(1);
      expect(stored[0].text).toBe('Submit report');
      expect(stored[0].dueDate).toBe('2026-11-18');
    });

    it('pre-selects the phrase date in the inline picker', () => {
      restoreWrites = failStorageWritesFor('todos', 'sync');
      warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      // Save failure skips clearInputs, so the pre-selection stays visible.
      submitViaEnter('Pay rent tomorrow');

      expect(document.getElementById('todo-due-date').value).toBe('2026-11-12');
      expect(document.getElementById('selected-date-text').textContent).not.toBe('Due Date');
      expect(document.getElementById('todo-due-time').disabled).toBe(false);
      expect(loadTodos()).toEqual([]);
    });

    it('keeps the picker date when the text has no phrase', () => {
      document.getElementById('todo-due-date').value = '2026-12-01';

      submitViaEnter('No phrase here');

      const stored = loadTodos();
      expect(stored).toHaveLength(1);
      expect(stored[0].text).toBe('No phrase here');
      expect(stored[0].dueDate).toBe('2026-12-01');
    });

    it('previews the phrase date in the picker while typing', () => {
      const input = document.getElementById('todo-input');
      input.value = 'Pay rent tomorrow';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      expect(document.getElementById('todo-due-date').value).toBe('2026-11-12');
      expect(document.getElementById('selected-date-text').textContent).not.toBe('Due Date');
      expect(document.getElementById('todo-due-time').disabled).toBe(false);
      expect(loadTodos()).toEqual([]);
    });

    it('keeps a manual picker date while typing text with no phrase', () => {
      document.getElementById('todo-due-date').value = '2026-12-01';

      const input = document.getElementById('todo-input');
      input.value = 'No phrase here';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      expect(document.getElementById('todo-due-date').value).toBe('2026-12-01');
      expect(loadTodos()).toEqual([]);
    });

    it('restores the earlier picker date when the phrase is deleted', () => {
      document.getElementById('todo-due-date').value = '2026-12-01';

      const input = document.getElementById('todo-input');
      input.value = 'Pay rent tomorrow';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(document.getElementById('todo-due-date').value).toBe('2026-11-12');

      input.value = 'Pay rent';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      expect(document.getElementById('todo-due-date').value).toBe('2026-12-01');
      expect(document.getElementById('todo-due-time').disabled).toBe(false);
      expect(loadTodos()).toEqual([]);
    });

    it('keeps a picker date chosen after the phrase preview when the phrase is removed', () => {
      const input = document.getElementById('todo-input');
      input.value = 'Pay rent tomorrow';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(document.getElementById('todo-due-date').value).toBe('2026-11-12');

      // Manual pick while the preview is showing must win over the restore.
      document.getElementById('todo-due-date').value = '2026-11-20';

      input.value = 'Pay rent';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      expect(document.getElementById('todo-due-date').value).toBe('2026-11-20');
      expect(loadTodos()).toEqual([]);
    });

    it('clears the preview when the phrase is removed and nothing was picked', () => {
      const input = document.getElementById('todo-input');
      input.value = 'Pay rent tomorrow';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(document.getElementById('todo-due-date').value).toBe('2026-11-12');

      input.value = 'Pay rent';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      expect(document.getElementById('todo-due-date').value).toBe('');
      expect(document.getElementById('todo-due-time').disabled).toBe(true);
      expect(loadTodos()).toEqual([]);
    });

    it('lets a phrase date win over a previously picked date', () => {
      document.getElementById('todo-due-date').value = '2026-12-01';

      submitViaEnter('Pay rent tomorrow');

      const stored = loadTodos();
      expect(stored[0].dueDate).toBe('2026-11-12');
      expect(stored[0].text).toBe('Pay rent');
    });

    it('stores invalid ISO text verbatim with no due date', () => {
      submitViaEnter('Pay rent 2026-02-31');

      const stored = loadTodos();
      expect(stored).toHaveLength(1);
      expect(stored[0].text).toBe('Pay rent 2026-02-31');
      expect(stored[0].dueDate).toBeNull();
      expect(document.getElementById('todo-due-date').value).toBe('');
    });

    it('keeps a whole-input phrase as the todo text', () => {
      submitViaEnter('tomorrow');

      const stored = loadTodos();
      expect(stored).toHaveLength(1);
      expect(stored[0].text).toBe('tomorrow');
      expect(stored[0].dueDate).toBe('2026-11-12');
    });

    it('resolves a weekday phrase on the add path', () => {
      submitViaButton('Call mom on Friday');

      const stored = loadTodos();
      expect(stored[0].text).toBe('Call mom on');
      expect(stored[0].dueDate).toBe('2026-11-13');
    });
  });
});

describe('External todo sync (issue #1233)', () => {
  it('reloads in-memory todos when storage changes outside the page', async () => {
    addTodo('Original');
    const id = loadTodos()[0].id;

    await chrome.storage.local.set({
      todos: JSON.stringify([
        {
          id,
          text: 'Renamed externally',
          completed: false,
          completedAt: null,
          recurrence: null,
          dueDate: null,
          dueTime: null,
          priority: 'medium',
          createdAt: '2026-11-16T00:00:00.000Z',
          order: 0
        }
      ])
    });

    expect(document.querySelector('.todo-item .todo-text')?.textContent).toBe('Renamed externally');

    // A later local save must carry the external change instead of clobbering
    // it with the stale pre-change array.
    addTodo('Second');
    const texts = loadTodos().map((todo) => todo.text);
    expect(texts).toContain('Renamed externally');
    expect(texts).toContain('Second');
    expect(texts).not.toContain('Original');
  });

  it('dispatches todoCompleted when another context completes a todo', async () => {
    addTodo('External');
    const id = loadTodos()[0].id;
    const dispatched = [];
    const onCompleted = (event) => dispatched.push(event.detail.id);
    window.addEventListener('todoCompleted', onCompleted);

    try {
      await chrome.storage.local.set({
        todos: JSON.stringify([
          {
            id,
            text: 'External',
            completed: true,
            completedAt: '2026-11-16T12:00:00.000Z',
            recurrence: null,
            dueDate: null,
            dueTime: null,
            priority: 'medium',
            createdAt: '2026-11-16T00:00:00.000Z',
            order: 0
          }
        ])
      });

      expect(dispatched).toEqual([id]);
    } finally {
      window.removeEventListener('todoCompleted', onCompleted);
    }
  });

  it('does not re-dispatch todoCompleted for its own save', async () => {
    addTodo('Own');
    const id = loadTodos()[0].id;
    const dispatched = [];
    const onCompleted = (event) => dispatched.push(event.detail.id);
    window.addEventListener('todoCompleted', onCompleted);

    try {
      toggleTodo(id);

      expect(loadTodos()[0].completed).toBe(true);
      expect(dispatched).toEqual([id]);
    } finally {
      window.removeEventListener('todoCompleted', onCompleted);
    }
  });

  it('keeps a service-worker dueDate advance across the next local save', async () => {
    addTodo('Weekly', { dueDate: '2026-11-16', priority: 'medium', recurrence: 'weekly' });
    const id = loadTodos()[0].id;

    // What the service worker persists after a recurring Mark done: the due
    // date advanced one interval while the todo stays incomplete.
    const advanced = { ...loadTodos()[0], dueDate: '2026-11-23' };
    await chrome.storage.local.set({ todos: JSON.stringify([advanced]) });

    addTodo('Another');
    const stored = loadTodos().find((todo) => todo.id === id);
    expect(stored.dueDate).toBe('2026-11-23');
  });

  it('ignores storage changes to keys other than todos', async () => {
    addTodo('Keep me');
    const dispatched = [];
    const onCompleted = (event) => dispatched.push(event.detail.id);
    window.addEventListener('todoCompleted', onCompleted);

    try {
      await chrome.storage.local.set({ todoSortOrder: 'az' });

      expect(dispatched).toHaveLength(0);
      expect(document.querySelector('.todo-item .todo-text')?.textContent).toBe('Keep me');
    } finally {
      window.removeEventListener('todoCompleted', onCompleted);
    }
  });
});

describe('Clear completed dialog Escape cleanup (issue #1252)', () => {
  beforeAll(() => {
    injectScript('src/features/shortcuts.js');
  });

  it('Escape with focus outside detaches listeners so a re-open clears once', () => {
    addTodo('Keep');
    addTodo('Done one');
    const doneId = loadTodos().find(todo => todo.text === 'Done one').id;
    toggleTodo(doneId);
    const setItemSpy = vi.spyOn(localStorage, 'setItem');

    clearCompleted();
    const dialog = document.getElementById('clear-completed-dialog');
    const removeSpies = [
      document.getElementById('clear-completed-confirm'),
      dialog.querySelector('.ai-confirm-cancel'),
      dialog.querySelector('.ai-confirm-overlay'),
    ].map(el => vi.spyOn(el, 'removeEventListener'));
    document.activeElement?.blur();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog.classList.contains('ai-confirm-open')).toBe(false);
    removeSpies.forEach(spy => expect(spy).toHaveBeenCalledWith('click', expect.any(Function)));

    clearCompleted();
    setItemSpy.mockClear();
    document.getElementById('clear-completed-confirm').click();

    expect(setItemSpy.mock.calls.filter(([key]) => key === 'todos')).toHaveLength(1);
    expect(loadTodos().map(todo => todo.text)).toEqual(['Keep']);
    setItemSpy.mockRestore();
  });
});

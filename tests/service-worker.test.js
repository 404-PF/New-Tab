import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

beforeAll(() => {
  injectScript('backgrounds/service-worker.js');
});

beforeEach(async () => {
  // The invalid-dueDate warning dedup lives in chrome.storage.local (see
  // warnedInvalidDueDates in service-worker.js), so clearing storage also
  // isolates the warning-state assertions between tests.
  await chrome.storage.local.clear();
  chrome.notifications._notifications = {};
});

afterEach(() => {
  vi.useRealTimers();
});

describe('service worker todo reminders', () => {
  it('advanceDueDate clamps the monthly anchor through short months (mirror of todo.js, #1276)', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-03-15T12:00:00'));
      const advanceDueDate = globalThis.advanceDueDate;
      expect(advanceDueDate('2026-01-31', 'monthly', 31)).toBe('2026-03-31');
      expect(advanceDueDate('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
      expect(advanceDueDate('2026-02-28', 'monthly', 29)).toBe('2026-03-29');
    } finally {
      vi.useRealTimers();
    }
  });

  it('warns and skips todos with a malformed dueDate', async () => {
    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'slash', text: 'Slash date', completed: false, dueDate: '12/31/2026' },
        { id: 'iso', text: 'ISO datetime', completed: false, dueDate: '2026-08-11T12:00:00' },
        { id: 'partial', text: 'Partial date', completed: false, dueDate: '2026-08' },
        { id: 'rollover', text: 'Rollover date', completed: false, dueDate: '2026-02-30' }
      ])
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await checkReminders();

      const warned = warnSpy.mock.calls.filter((call) => String(call[0]).includes('invalid dueDate'));
      expect(warned).toHaveLength(4);
      expect(warned.map((call) => call[1])).toEqual(['slash', 'iso', 'partial', 'rollover']);
      expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
      expect(await chrome.storage.local.get('todoReminderNotified')).toEqual({ todoReminderNotified: {} });
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('warns only once for a persistent malformed dueDate across checks', async () => {
    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'persist', text: 'Broken', completed: false, dueDate: '2026-02-30' }
      ])
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await checkReminders();
      await checkReminders();

      const warned = warnSpy.mock.calls.filter((call) => String(call[0]).includes('invalid dueDate'));
      expect(warned).toHaveLength(1);
      expect(warned.map((call) => call[1])).toEqual(['persist']);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('does not re-warn after a service-worker restart (warned state is persisted)', async () => {
    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'reboot', text: 'Broken', completed: false, dueDate: '2026-02-30' }
      ])
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await checkReminders();
      const warnedOnce = warnSpy.mock.calls.filter((call) => String(call[0]).includes('invalid dueDate'));
      expect(warnedOnce).toHaveLength(1);
      expect(await chrome.storage.local.get('warnedInvalidDueDates')).toEqual({
        warnedInvalidDueDates: { 'reboot_2026-02-30': true }
      });

      // Simulate an MV3 worker suspension: re-evaluating the module resets all
      // in-memory state, but chrome.storage.local persists across the restart.
      // Drop the listeners the previous evaluation registered so the shared
      // chrome mocks don't accumulate a second copy of each handler.
      chrome.notifications.onClicked._clearListeners();
      chrome.notifications.onButtonClicked._clearListeners();
      chrome.runtime.onMessage._clearListeners();
      injectScript('backgrounds/service-worker.js');
      expect(chrome.notifications.onClicked._listeners).toHaveLength(1);
      expect(chrome.notifications.onButtonClicked._listeners).toHaveLength(1);
      expect(chrome.runtime.onMessage._listeners).toHaveLength(1);

      warnSpy.mockClear();
      await checkReminders();

      const warnedAfterRestart = warnSpy.mock.calls.filter((call) => String(call[0]).includes('invalid dueDate'));
      expect(warnedAfterRestart).toHaveLength(0);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('warns again when a malformed dueDate value changes', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await chrome.storage.local.set({
        todoReminderEnabled: 'true',
        todoReminderLeadTime: '30',
        todoReminderNotified: {},
        todos: JSON.stringify([
          { id: 'flip', text: 'Broken', completed: false, dueDate: '2026-02-30' }
        ])
      });
      await checkReminders();
      await chrome.storage.local.set({
        todos: JSON.stringify([
          { id: 'flip', text: 'Broken', completed: false, dueDate: '2026-13-01' }
        ])
      });
      await checkReminders();

      const warned = warnSpy.mock.calls.filter((call) => String(call[0]).includes('invalid dueDate'));
      expect(warned).toHaveLength(2);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('silently skips todos without a due date', async () => {
    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'null-date', text: 'Null', completed: false, dueDate: null },
        { id: 'no-date', text: 'Undefined', completed: false }
      ])
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await checkReminders();

      expect(warnSpy).not.toHaveBeenCalled();
      expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('warns for an empty-string dueDate and does not notify', async () => {
    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'empty-date', text: 'Empty', completed: false, dueDate: '' }
      ])
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await checkReminders();

      const warned = warnSpy.mock.calls.filter((call) => String(call[0]).includes('invalid dueDate'));
      expect(warned).toHaveLength(1);
      expect(warned.map((call) => call[1])).toEqual(['empty-date']);
      expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
      expect(await chrome.storage.local.get('warnedInvalidDueDates')).toEqual({
        warnedInvalidDueDates: { 'empty-date_': true }
      });
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('fires a reminder for a dueDate inside the lead-time window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'due', text: 'Finish report', completed: false, dueDate: '2026-08-11' }
      ])
    });

    await checkReminders();

    const notification = chrome.notifications._notifications['todo_reminder_due'];
    expect(notification).toBeTruthy();
    expect(notification.message).toContain('Finish report');
    expect(notification.message).toContain('due');
  });

  /**
   * Verifies that a failed reminder notification remains retryable.
   */
  async function verifyReminderRetryAfterNotificationFailure() {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'retry', text: 'Retry reminder', completed: false, dueDate: '2026-08-11' }
      ])
    });

    const createSpy = vi.spyOn(chrome.notifications, 'create')
      .mockRejectedValueOnce(new Error('Permission denied'));

    try {
      await checkReminders();

      expect(chrome.notifications._notifications['todo_reminder_retry']).toBeUndefined();
      expect(await chrome.storage.local.get('todoReminderNotified')).toEqual({
        todoReminderNotified: {}
      });

      await checkReminders();

      expect(chrome.notifications._notifications['todo_reminder_retry']).toBeTruthy();
      expect(await chrome.storage.local.get('todoReminderNotified')).toEqual({
        todoReminderNotified: {
          'retry_2026-08-11': expect.any(Number)
        }
      });
      expect(createSpy).toHaveBeenCalledTimes(2);
    } finally {
      createSpy.mockRestore();
    }
  }

  it('does not mark a reminder as notified when notification creation fails', verifyReminderRetryAfterNotificationFailure);

  it('fires a reminder at due time with "At due time" (leadTime = 0)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 30s before the end-of-day due instant: with leadTime 0 the window must be
    // at least one check interval wide (not a zero-width instant at
    // 23:59:59.000), or this check would fall before it and never fire.
    vi.setSystemTime(new Date(2026, 7, 11, 23, 59, 30));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'due-now', text: 'Pay rent', completed: false, dueDate: '2026-08-11' }
      ])
    });

    await checkReminders();

    const notification = chrome.notifications._notifications['todo_reminder_due-now'];
    expect(notification).toBeTruthy();
    expect(notification.message).toContain('Pay rent');
    expect(notification.message).toContain('due');
  });

  it('does not fire before the due date with "At due time" (leadTime = 0)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 10, 23, 59, 30));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'due-tomorrow', text: 'Book flight', completed: false, dueDate: '2026-08-11' }
      ])
    });

    await checkReminders();

    expect(chrome.notifications._notifications['todo_reminder_due-tomorrow']).toBeUndefined();
    expect(await chrome.storage.local.get('todoReminderNotified')).toEqual({ todoReminderNotified: {} });
  });

  it('does not fire for a dueDate outside the lead-time window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 10, 0, 0));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'later', text: 'Not due yet', completed: false, dueDate: '2026-08-11' }
      ])
    });

    await checkReminders();

    expect(chrome.notifications._notifications['todo_reminder_later']).toBeUndefined();
    expect(await chrome.storage.local.get('todoReminderNotified')).toEqual({ todoReminderNotified: {} });
  });

  it('fires and records a reminder when a leadTime-0 check lands late within grace (issue #1090)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // The end-of-day due instant is 23:59:59.990; land ~30 s after it, the
    // routine MV3 late-fire case the hard cutoff used to drop silently.
    vi.setSystemTime(new Date(2026, 7, 12, 0, 0, 30));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'late', text: 'Pay rent', completed: false, dueDate: '2026-08-11' }
      ])
    });

    await checkReminders();

    const notification = chrome.notifications._notifications['todo_reminder_late'];
    expect(notification).toBeTruthy();
    expect(notification.message).toContain('Pay rent');
    const data = await chrome.storage.local.get('todoReminderNotified');
    expect(data.todoReminderNotified['late_2026-08-11']).toBeGreaterThan(0);
  });

  it('does not re-notify a late reminder recorded within grace', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 12, 0, 0, 30));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: { 'late_2026-08-11': Date.now() },
      todos: JSON.stringify([
        { id: 'late', text: 'Pay rent', completed: false, dueDate: '2026-08-11' }
      ])
    });

    await checkReminders();

    expect(chrome.notifications._notifications['todo_reminder_late']).toBeUndefined();
    expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
  });

  it('still skips a leadTime-0 check beyond the grace window (issue #1090)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 2+ minutes past the due instant: well beyond the one-interval grace,
    // so the anti-stale guarantee must still win.
    vi.setSystemTime(new Date(2026, 7, 12, 0, 2, 0));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'stale', text: 'Pay rent', completed: false, dueDate: '2026-08-11' }
      ])
    });

    await checkReminders();

    expect(chrome.notifications._notifications['todo_reminder_stale']).toBeUndefined();
    expect(await chrome.storage.local.get('todoReminderNotified')).toEqual({ todoReminderNotified: {} });
  });

  it('still skips a leadTime-0 check 75 s after due, just past the one-interval grace (issue #1090)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 75 s past the end-of-day due instant: above the 60 s grace, below a 90 s grace.
    vi.setSystemTime(new Date(2026, 7, 12, 0, 1, 15));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'edge', text: 'Pay rent', completed: false, dueDate: '2026-08-11' }
      ])
    });

    await checkReminders();

    expect(chrome.notifications._notifications['todo_reminder_edge']).toBeUndefined();
    expect(await chrome.storage.local.get('todoReminderNotified')).toEqual({ todoReminderNotified: {} });
  });

  it('retries a durable pending mark past the grace window (issue #1090 review)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 75 s past due: beyond the one-interval grace for fresh candidates, but
    // a durable PENDING_NOTIFIED_MARK whose confirmation never landed must
    // still be retried instead of being stranded un-retried forever.
    vi.setSystemTime(new Date(2026, 7, 12, 0, 1, 15));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: { 'stranded_2026-08-11': 'pending' },
      todos: JSON.stringify([
        { id: 'stranded', text: 'Pay rent', completed: false, dueDate: '2026-08-11' }
      ])
    });

    await checkReminders();

    const notification = chrome.notifications._notifications['todo_reminder_stranded'];
    expect(notification).toBeTruthy();
    expect(notification.message).toContain('Pay rent');
    const data = await chrome.storage.local.get('todoReminderNotified');
    expect(data.todoReminderNotified['stranded_2026-08-11']).toBeGreaterThan(0);
  });

  it('fires and records a dueTime todo late within grace (issue #1090)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // dueTime 23:00 pins the due instant to 23:00:00.000; land 30 s late.
    vi.setSystemTime(new Date(2026, 7, 11, 23, 0, 30));

    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '0',
      todoReminderNotified: {},
      todos: JSON.stringify([
        { id: 'timed', text: 'Standup', completed: false, dueDate: '2026-08-11', dueTime: '23:00' }
      ])
    });

    await checkReminders();

    const notification = chrome.notifications._notifications['todo_reminder_timed'];
    expect(notification).toBeTruthy();
    expect(notification.message).toContain('Standup');
    const data = await chrome.storage.local.get('todoReminderNotified');
    expect(data.todoReminderNotified['timed_2026-08-11_23:00']).toBeGreaterThan(0);
  });

  it('still fires a reminder for a dueTime inside a DST spring-forward gap (issue #1770)', async () => {
    const originalTZ = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      vi.useFakeTimers({ toFake: ['Date'] });
      // 02:30 does not exist on 2026-03-08 in New York; the engine shifts it to 03:30.
      vi.setSystemTime(new Date(2026, 2, 8, 3, 30, 30));

      await chrome.storage.local.set({
        todoReminderEnabled: 'true',
        todoReminderLeadTime: '0',
        todoReminderNotified: {},
        todos: JSON.stringify([
          { id: 'gap', text: 'Gap todo', completed: false, dueDate: '2026-03-08', dueTime: '02:30' }
        ])
      });

      await checkReminders();

      const notification = chrome.notifications._notifications['todo_reminder_gap'];
      expect(notification).toBeTruthy();
      expect(notification.message).toContain('Gap todo');
      expect(notification.message).toContain('2:30');
      expect(notification.message).not.toContain('3:30');
    } finally {
      if (originalTZ === undefined) delete process.env.TZ;
      else process.env.TZ = originalTZ;
    }
  });

  it('rejects a dueTime skipped by a DST spring-forward (issue #1523)', () => {
    const originalTZ = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      // 2026-03-08 in New York: 02:00 jumps straight to 03:00.
      expect(parseDueDate('2026-03-08', '02:30')).toBeNull();
      expect(parseDueDate('2026-03-08', '03:30').getHours()).toBe(3);
      expect(parseDueDate('2026-03-08', '01:30').getHours()).toBe(1);
      expect(parseDueDate('2026-03-08', '02:30', { allowGap: true }).getHours()).toBe(3);
    } finally {
      if (originalTZ === undefined) delete process.env.TZ;
      else process.env.TZ = originalTZ;
    }
  });
});

describe('service worker toolbar action (issue #944)', () => {
  beforeAll(() => {
    // Prior tests in this file may have re-injected the worker (each injection
    // registers another copy of every listener), so drop the accumulated
    // action listeners and evaluate a single fresh copy.
    chrome.action.onClicked._clearListeners();
    injectScript('backgrounds/service-worker.js');
  });

  it('registers exactly one chrome.action.onClicked listener', () => {
    expect(chrome.action.onClicked._listeners).toHaveLength(1);
  });

  it('opens New-Tab.html when the toolbar icon is clicked', () => {
    const tabsSpy = vi.spyOn(chrome.tabs, 'create');

    try {
      const listener = chrome.action.onClicked._listeners[0];
      expect(listener).toBeDefined();
      listener({ id: 7, url: 'https://example.com/' });

      expect(tabsSpy).toHaveBeenCalledTimes(1);
      expect(tabsSpy).toHaveBeenCalledWith({ url: 'New-Tab.html' });
    } finally {
      tabsSpy.mockRestore();
    }
  });

  it('skips registration without throwing when chrome.action is unavailable', () => {
    const originalAction = chrome.action;

    try {
      chrome.action = undefined;
      expect(() => injectScript('backgrounds/service-worker.js')).not.toThrow();
    } finally {
      chrome.action = originalAction;
      chrome.action.onClicked._clearListeners();
      injectScript('backgrounds/service-worker.js');
    }

    expect(chrome.action.onClicked._listeners).toHaveLength(1);
  });
});

describe('service worker storage lastError handling (issue #994)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
  });

  // Deliberately does not seed todoReminderNotified: the chrome.storage.local
  // mock hands out the live stored object from get, so seeding {} would let
  // the in-memory notified mark leak into storage even when the write fails
  // and would mask the failed-write path this suite covers.
  async function seedDueTodo() {
    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todos: JSON.stringify([
        { id: 'due', text: 'Finish report', completed: false, dueDate: '2026-08-11' }
      ])
    });
  }

  function failSetWrite(items, callback) {
    chrome.runtime.lastError = { message: 'QUOTA_BYTES quota exceeded' };
    try {
      if (callback) callback();
    } finally {
      chrome.runtime.lastError = null;
    }
  }

  it('fails the check and skips the notification when the notified-map write reports lastError', async () => {
    await seedDueTodo();
    const setSpy = vi.spyOn(chrome.storage.local, 'set').mockImplementation(failSetWrite);

    try {
      await expect(checkReminders()).rejects.toThrow('QUOTA_BYTES quota exceeded');
      await expect(checkReminders()).rejects.toThrow('QUOTA_BYTES quota exceeded');

      // The reminder must not fire while its notified mark cannot be written,
      // otherwise every alarm check would repeat it.
      expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);
      const data = await chrome.storage.local.get('todoReminderNotified');
      expect(data.todoReminderNotified).toBeUndefined();
    } finally {
      setSpy.mockRestore();
    }
  });

  it('notifies exactly once when only the first notified-map write fails', async () => {
    await seedDueTodo();
    const originalSet = chrome.storage.local.set.bind(chrome.storage.local);
    let failNext = true;
    const setSpy = vi.spyOn(chrome.storage.local, 'set').mockImplementation((items, callback) => {
      if (failNext) {
        failNext = false;
        failSetWrite(items, callback);
        return;
      }
      return originalSet(items, callback);
    });

    try {
      await expect(checkReminders()).rejects.toThrow('QUOTA_BYTES quota exceeded');
      expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);

      await checkReminders();

      expect(Object.keys(chrome.notifications._notifications)).toEqual(['todo_reminder_due']);
      const data = await chrome.storage.local.get('todoReminderNotified');
      expect(data.todoReminderNotified).toHaveProperty('due_2026-08-11');
    } finally {
      setSpy.mockRestore();
    }
  });

  it('fails the check when the storage read reports lastError', async () => {
    const getSpy = vi.spyOn(chrome.storage.local, 'get').mockImplementation((keys, callback) => {
      chrome.runtime.lastError = { message: 'storage unavailable' };
      try {
        if (callback) callback({});
      } finally {
        chrome.runtime.lastError = null;
      }
    });

    try {
      // A failed read must reject instead of resolving like an empty result.
      await expect(checkReminders()).rejects.toThrow('storage unavailable');
    } finally {
      getSpy.mockRestore();
    }
  });

  it('fails the sync reset when the notified-map write reports lastError', async () => {
    await chrome.storage.local.set({ todoReminderEnabled: 'false' });
    const setSpy = vi.spyOn(chrome.storage.local, 'set').mockImplementationOnce(failSetWrite);

    try {
      await expect(checkReminders(JSON.stringify([]), { resetNotified: true }))
        .rejects.toThrow('QUOTA_BYTES quota exceeded');
    } finally {
      setSpy.mockRestore();
    }
  });

  it('reports a queued syncTodos check failure instead of acking early', async () => {
    await seedDueTodo();
    chrome.runtime.onMessage._clearListeners();
    injectScript('backgrounds/service-worker.js');

    // Hang the leading check on its storage read so the syncTodos call below
    // is forced through the pending queue.
    let resolveFirstGet;
    const originalGet = chrome.storage.local.get.bind(chrome.storage.local);
    const getSpy = vi.spyOn(chrome.storage.local, 'get').mockImplementation((keys, callback) => {
      if (resolveFirstGet) {
        // Only the leading check hangs; later reads report lastError below.
        chrome.runtime.lastError = { message: 'storage unavailable' };
        try {
          if (callback) callback({});
        } finally {
          chrome.runtime.lastError = null;
        }
        return;
      }
      return new Promise((resolve) => {
        resolveFirstGet = () => {
          originalGet(keys, callback).then(resolve);
        };
      });
    });

    const firstPromise = checkReminders();

    const responses = [];
    const listener = chrome.runtime.onMessage._listeners[0];
    const keepsChannelOpen = listener(
      { type: 'syncTodos', todos: JSON.stringify([]), resetNotified: true },
      { tab: { id: 1 } },
      (response) => responses.push(response)
    );
    expect(keepsChannelOpen).toBe(true);

    try {
      // Flush microtasks: the queued check has not run, so no response may be
      // sent yet (the early-ack regression reported ok:true here).
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(responses).toHaveLength(0);

      resolveFirstGet();
      await firstPromise;
      await new Promise((resolve) => setTimeout(resolve, 0));

      // The queued check's storage failure must reach sendResponse.
      expect(responses).toEqual([{ ok: false }]);
    } finally {
      getSpy.mockRestore();
    }
  });

  it('retries a reminder left pending when notification creation and the cleanup write both fail', async () => {
    await seedDueTodo();
    const originalSet = chrome.storage.local.set.bind(chrome.storage.local);
    let setCalls = 0;
    const setSpy = vi.spyOn(chrome.storage.local, 'set').mockImplementation((items, callback) => {
      setCalls += 1;
      if (setCalls === 1) {
        // Clone the notified map on the successful pre-persist so the
        // in-memory rollback below cannot mutate the durable copy (the shared
        // mock otherwise stores the live object).
        const cloned = {
          ...items,
          todoReminderNotified: items.todoReminderNotified
            ? { ...items.todoReminderNotified }
            : items.todoReminderNotified
        };
        return originalSet(cloned, callback);
      }
      failSetWrite(items, callback);
    });
    const createSpy = vi.spyOn(chrome.notifications, 'create')
      .mockRejectedValueOnce(new Error('Permission denied'));

    try {
      await expect(checkReminders()).rejects.toThrow('QUOTA_BYTES quota exceeded');
      expect(Object.keys(chrome.notifications._notifications)).toHaveLength(0);

      // The pre-persisted mark must stay retryable, not become a durable
      // timestamp that suppresses the reminder forever.
      const pendingData = await chrome.storage.local.get('todoReminderNotified');
      expect(pendingData.todoReminderNotified).toEqual({ 'due_2026-08-11': 'pending' });

      setSpy.mockRestore();
      createSpy.mockRestore();
      await checkReminders();

      expect(Object.keys(chrome.notifications._notifications)).toEqual(['todo_reminder_due']);
      const data = await chrome.storage.local.get('todoReminderNotified');
      expect(data.todoReminderNotified).toHaveProperty('due_2026-08-11');
      expect(typeof data.todoReminderNotified['due_2026-08-11']).toBe('number');
    } finally {
      setSpy.mockRestore();
      createSpy.mockRestore();
    }
  });
});

describe('todo reminder notification actions (issue #1233)', () => {
  beforeAll(() => {
    // Earlier describes re-injected the worker several times; start from one
    // clean copy of every listener this suite drives directly.
    chrome.notifications.onClicked._clearListeners();
    chrome.notifications.onButtonClicked._clearListeners();
    chrome.runtime.onMessage._clearListeners();
    injectScript('backgrounds/service-worker.js');
  });

  // The button handler kicks off an async runExclusive task; one macrotask
  // drains the microtask chain the mocked storage calls resolve through.
  function flushAction() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  async function seedReminder(todos, leadTime = '30') {
    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: leadTime,
      todoReminderNotified: {},
      todos: JSON.stringify(todos)
    });
  }

  it('adds Mark done and Snooze action buttons to the reminder notification', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await seedReminder([
      { id: 'due', text: 'Finish report', completed: false, dueDate: '2026-08-11' }
    ]);

    await checkReminders();

    const notification = chrome.notifications._notifications['todo_reminder_due'];
    expect(notification).toBeTruthy();
    expect(notification.buttons).toEqual([
      { title: 'Mark done' },
      { title: 'Snooze' }
    ]);
  });

  it('completes the todo and clears its reminder state on Mark done', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await seedReminder([
      {
        id: 'plain',
        text: 'Finish report',
        completed: false,
        dueDate: '2026-08-11',
        recurrence: null,
        subtasks: [{ id: 's1', text: 'part', checked: true }]
      }
    ]);
    await checkReminders();
    expect(chrome.notifications._notifications['todo_reminder_plain']).toBeTruthy();

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_plain', 0);
    await flushAction();

    const data = await chrome.storage.local.get(['todos', 'todoReminderNotified', 'todoReminderSnoozedUntil']);
    const todos = JSON.parse(data.todos);
    expect(todos[0].completed).toBe(true);
    expect(typeof todos[0].completedAt).toBe('string');
    // Non-recurring todos keep their subtask checks (mirror of toggleTodo).
    expect(todos[0].subtasks[0].checked).toBe(true);
    expect(data.todoReminderNotified).toEqual({});
    expect(data.todoReminderSnoozedUntil).toEqual({});
    expect(chrome.notifications._notifications['todo_reminder_plain']).toBeUndefined();
  });

  it('records a Mark done completion in todoStats when stats are enabled', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await chrome.storage.local.set({ todoStatsEnabled: 'true' });
    await seedReminder([
      { id: 'counted', text: 'Count me', completed: false, dueDate: '2026-08-11', recurrence: null }
    ]);
    await checkReminders();

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_counted', 0);
    await flushAction();

    const { todoStats } = await chrome.storage.local.get(['todoStats']);
    const stats = JSON.parse(todoStats);
    expect(stats.days['2026-08-11']).toBe(1);
    expect(stats.completedIds['2026-08-11']).toEqual(['counted']);
    expect(stats.currentStreak).toBe(1);
  });

  it('does not touch todoStats on Mark done when stats are disabled', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await chrome.storage.local.set({ todoStatsEnabled: 'false' });
    await seedReminder([
      { id: 'uncounted', text: 'Skip me', completed: false, dueDate: '2026-08-11', recurrence: null }
    ]);
    await checkReminders();

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_uncounted', 0);
    await flushAction();

    const { todoStats } = await chrome.storage.local.get(['todoStats']);
    expect(todoStats).toBeUndefined();
  });

  it('keeps a reopened todo whose stored completion predates the page snapshot', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    const reopened = { id: 'reopened', text: 'Reopened', completed: false, completedAt: null, dueDate: '2026-08-11', recurrence: null };
    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([{ ...reopened, completed: true, completedAt: new Date(2026, 7, 11, 23, 0, 0).toISOString() }])
    });
    await checkReminders(JSON.stringify([reopened]), { sentAt: new Date(2026, 7, 11, 23, 30, 0).getTime() });
    expect(chrome.notifications._notifications['todo_reminder_reopened']).toBeTruthy();
  });

  it('drops a todo marked done after the page snapshot was taken', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    const stale = { id: 'stale', text: 'Stale', completed: false, completedAt: null, dueDate: '2026-08-11', recurrence: null };
    await chrome.storage.local.set({
      todoReminderEnabled: 'true',
      todoReminderLeadTime: '30',
      todoReminderNotified: {},
      todos: JSON.stringify([{ ...stale, completed: true, completedAt: new Date(2026, 7, 11, 23, 40, 0).toISOString() }])
    });
    await checkReminders(JSON.stringify([stale]), { sentAt: new Date(2026, 7, 11, 23, 30, 0).getTime() });
    expect(chrome.notifications._notifications['todo_reminder_stale']).toBeUndefined();
  });

  it('drops a stale reminder snapshot queued behind Mark done', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    const stale = { id: 'stale', text: 'Stale', completed: false, completedAt: null, dueDate: '2026-08-11', recurrence: null };
    const control = { id: 'control', text: 'Control', completed: false, completedAt: null, dueDate: '2026-08-11', recurrence: null };
    await seedReminder([stale, control]);
    await checkReminders();
    expect(chrome.notifications._notifications['todo_reminder_stale']).toBeTruthy();

    // Clear the control's initial notification so the final assertion proves it is re-created.
    delete chrome.notifications._notifications['todo_reminder_control'];
    await chrome.storage.local.set({ todoReminderNotified: {} });

    // Mark done is queued first; the stale snapshot check runs behind it.
    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_stale', 0);
    const staleCheck = checkReminders(JSON.stringify([stale, control]), { sentAt: new Date(2026, 7, 11, 23, 30, 0).getTime() });
    await Promise.all([staleCheck, flushAction()]);
    await flushAction();

    const data = await chrome.storage.local.get(['todos', 'todoReminderNotified']);
    expect(JSON.parse(data.todos).find((t) => t.id === 'stale').completed).toBe(true);
    expect(chrome.notifications._notifications['todo_reminder_stale']).toBeUndefined();
    expect(Object.keys(data.todoReminderNotified).some((key) => key.startsWith('stale_'))).toBe(false);
    expect(chrome.notifications._notifications['todo_reminder_control']).toBeTruthy();
  });

  it('does not clear another todo whose id only shares a prefix on Mark done', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await seedReminder([
      { id: 'task', text: 'Short', completed: false, dueDate: '2026-08-11' },
      { id: 'task_1', text: 'Other', completed: false, dueDate: '2026-08-11' }
    ]);
    await chrome.storage.local.set({
      todoReminderNotified: { 'task_1_2026-08-11': true }
    });

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_task', 0);
    await flushAction();

    const data = await chrome.storage.local.get(['todoReminderNotified']);
    expect(data.todoReminderNotified).toEqual({ 'task_1_2026-08-11': true });
  });

  it('re-merges Mark done when a concurrent page save overwrites the todos write', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await seedReminder([
      { id: 'plain', text: 'Finish report', completed: false, dueDate: '2026-08-11' }
    ]);
    await checkReminders();

    const originalSet = chrome.storage.local.set.bind(chrome.storage.local);
    let clobbered = false;
    const setSpy = vi.spyOn(chrome.storage.local, 'set').mockImplementation((items, callback) => {
      if (items.todos && !clobbered) {
        clobbered = true;
        // Stand in for a page saveTodos() that lands after the worker's write.
        const pageList = JSON.parse(items.todos);
        pageList.push({ id: 'page-added', text: 'Added in page', completed: false });
        return originalSet({ todos: JSON.stringify(pageList) }, callback);
      }
      return originalSet(items, callback);
    });

    try {
      chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_plain', 0);
      await flushAction();

      const data = await chrome.storage.local.get('todos');
      const todos = JSON.parse(data.todos);
      expect(todos.find((t) => t.id === 'plain').completed).toBe(true);
      expect(todos.find((t) => t.id === 'page-added')).toBeTruthy();
      expect(chrome.notifications._notifications['todo_reminder_plain']).toBeUndefined();
    } finally {
      setSpy.mockRestore();
    }
  });

  it('advances a recurring todo instead of completing it on Mark done', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await seedReminder([
      {
        id: 'weekly',
        text: 'Weekly report',
        completed: false,
        dueDate: '2026-08-11',
        recurrence: 'weekly',
        subtasks: [{ id: 's1', text: 'part', checked: true }]
      }
    ]);
    await checkReminders();

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_weekly', 0);
    await flushAction();

    const data = await chrome.storage.local.get('todos');
    const todos = JSON.parse(data.todos);
    expect(todos[0].dueDate).toBe('2026-08-18');
    expect(todos[0].completed).toBe(false);
    expect(todos[0].completedAt).toBeNull();
    expect(todos[0].subtasks[0].checked).toBe(false);
    expect(chrome.notifications._notifications['todo_reminder_weekly']).toBeUndefined();
  });

  it('keeps a persisted monthly anchor across clamped months on Mark done (issue #1383)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 1, 28, 23, 50, 0));
    await seedReminder([
      {
        id: 'monthly',
        text: 'Pay rent',
        completed: false,
        dueDate: '2026-02-28',
        recurrence: 'monthly',
        recurrenceAnchorDay: 31
      }
    ]);
    await checkReminders();

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_monthly', 0);
    await flushAction();

    const todos = JSON.parse((await chrome.storage.local.get('todos')).todos);
    expect(todos[0].dueDate).toBe('2026-03-31');
    expect(todos[0].recurrenceAnchorDay).toBe(31);
  });

  it('seeds a missing monthly anchor from the unclamped due date on Mark done (issue #1383)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 31, 23, 50, 0));
    await seedReminder([
      { id: 'legacy', text: 'Pay rent', completed: false, dueDate: '2026-01-31', recurrence: 'monthly' }
    ]);
    await checkReminders();

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_legacy', 0);
    await flushAction();

    const todos = JSON.parse((await chrome.storage.local.get('todos')).todos);
    expect(todos[0].dueDate).toBe('2026-02-28');
    expect(todos[0].recurrenceAnchorDay).toBe(31);
  });

  it('does not skip the next occurrence when a page save already advanced a recurring todo', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await seedReminder([
      {
        id: 'weekly',
        text: 'Weekly report',
        completed: false,
        dueDate: '2026-08-11',
        recurrence: 'weekly'
      }
    ]);
    await checkReminders();

    const originalSet = chrome.storage.local.set.bind(chrome.storage.local);
    let clobbered = false;
    const setSpy = vi.spyOn(chrome.storage.local, 'set').mockImplementation((items, callback) => {
      if (items.todos && !clobbered) {
        clobbered = true;
        const pageList = JSON.parse(items.todos);
        pageList.push({ id: 'page-added', text: 'Added in page', completed: false });
        return originalSet({ todos: JSON.stringify(pageList) }, callback);
      }
      return originalSet(items, callback);
    });

    try {
      chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_weekly', 0);
      await flushAction();

      const data = await chrome.storage.local.get('todos');
      const todos = JSON.parse(data.todos);
      const weekly = todos.find((t) => t.id === 'weekly');
      expect(weekly.dueDate).toBe('2026-08-18');
      expect(weekly.completed).toBe(false);
      expect(todos.find((t) => t.id === 'page-added')).toBeTruthy();
      expect(chrome.notifications._notifications['todo_reminder_weekly']).toBeUndefined();
    } finally {
      setSpy.mockRestore();
    }
  });

  it('schedules a recurring todo whose due date a page save cleared before Mark done', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await seedReminder([
      {
        id: 'weekly',
        text: 'Weekly report',
        completed: false,
        dueDate: '2026-08-11',
        recurrence: 'weekly'
      }
    ]);
    await checkReminders();
    expect(chrome.notifications._notifications['todo_reminder_weekly']).toBeTruthy();

    // The page clears the due date after the banner was shown but before the
    // button is clicked; the recurring todo must still be rescheduled.
    const pageList = JSON.parse((await chrome.storage.local.get('todos')).todos);
    pageList[0].dueDate = null;
    await chrome.storage.local.set({ todos: JSON.stringify(pageList) });

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_weekly', 0);
    await flushAction();

    const data = await chrome.storage.local.get('todos');
    const weekly = JSON.parse(data.todos).find((t) => t.id === 'weekly');
    expect(weekly.dueDate).toBe('2026-08-18');
    expect(weekly.completed).toBe(false);
    expect(chrome.notifications._notifications['todo_reminder_weekly']).toBeUndefined();
  });

  it('snoozes the reminder and re-fires it after the snooze expires past grace', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 30 s before the end-of-day due instant: inside the reminder window, so
    // the first check fires a real notification to snooze.
    vi.setSystemTime(new Date(2026, 7, 11, 23, 59, 30));
    await seedReminder(
      [{ id: 'rent', text: 'Pay rent', completed: false, dueDate: '2026-08-11' }],
      '0'
    );
    await checkReminders();
    expect(chrome.notifications._notifications['todo_reminder_rent']).toBeTruthy();

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_rent', 1);
    await flushAction();

    const snoozed = await chrome.storage.local.get(['todoReminderNotified', 'todoReminderSnoozedUntil']);
    // The notified mark is demoted to pending so the reminder reliably
    // re-fires after the snooze even though grace has long lapsed.
    expect(snoozed.todoReminderNotified).toEqual({ 'rent_2026-08-11': 'pending' });
    expect(snoozed.todoReminderSnoozedUntil['rent']).toBe(Date.now() + 10 * 60 * 1000);
    expect(chrome.alarms._alarms['todoSnooze_rent']).toEqual({ delayInMinutes: 10 });
    expect(chrome.notifications._notifications['todo_reminder_rent']).toBeUndefined();

    // Still snoozed: the pending mark must not re-fire during suppression.
    await checkReminders();
    expect(chrome.notifications._notifications['todo_reminder_rent']).toBeUndefined();

    // 20 minutes past due: the snooze expired and the #1090 grace window is
    // long gone, yet the pending mark must deliver the reminder again.
    vi.setSystemTime(new Date(2026, 7, 12, 0, 20, 0));
    await checkReminders();
    expect(chrome.notifications._notifications['todo_reminder_rent']).toBeTruthy();

    const confirmed = await chrome.storage.local.get('todoReminderNotified');
    expect(confirmed.todoReminderNotified['rent_2026-08-11']).toBeGreaterThan(0);

    // Timestamp-confirmed: a further check must not double-fire. The
    // notification-ID list alone cannot prove that (recreating the same ID
    // leaves the list unchanged), so record the create count instead.
    const createSpy = vi.spyOn(chrome.notifications, 'create');
    const createsBeforeFinalCheck = createSpy.mock.calls.length;
    try {
      await checkReminders();
      expect(createSpy.mock.calls.length).toBe(createsBeforeFinalCheck);
      expect(Object.keys(chrome.notifications._notifications)).toEqual(['todo_reminder_rent']);
    } finally {
      createSpy.mockRestore();
    }
  });

  it('serializes a Mark done click behind an in-flight reminder check', async () => {
    await seedReminder([
      { id: 'queued', text: 'Queued', completed: false, dueDate: '2026-08-11' }
    ]);
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));

    // Hang the leading check on its storage read so the button click below is
    // forced through runExclusive's pending queue instead of racing it.
    let resolveFirstGet;
    const originalGet = chrome.storage.local.get.bind(chrome.storage.local);
    const getSpy = vi.spyOn(chrome.storage.local, 'get').mockImplementation((keys, callback) => {
      if (resolveFirstGet) return originalGet(keys, callback);
      return new Promise((resolve) => {
        resolveFirstGet = () => {
          originalGet(keys, callback).then(resolve);
        };
      });
    });

    try {
      const firstPromise = checkReminders();
      chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_queued', 0);
      await flushAction();

      // The mutation must not run while the check holds the critical section.
      const during = await chrome.storage.local.get('todos');
      expect(JSON.parse(during.todos)[0].completed).toBe(false);

      resolveFirstGet();
      await firstPromise;
      await flushAction();

      const after = await chrome.storage.local.get('todos');
      expect(JSON.parse(after.todos)[0].completed).toBe(true);
    } finally {
      getSpy.mockRestore();
    }
  });

  it('ignores clicks on unrelated notifications and unknown button indices', async () => {
    await seedReminder([
      { id: 'safe', text: 'Untouched', completed: false, dueDate: '2026-08-11' }
    ]);
    const listener = chrome.notifications.onButtonClicked._listeners[0];

    expect(() => listener('other_notification', 0)).not.toThrow();
    expect(() => listener('todo_reminder_safe', 7)).not.toThrow();
    await flushAction();

    const data = await chrome.storage.local.get('todos');
    expect(JSON.parse(data.todos)[0].completed).toBe(false);
  });

  it('drops reminder state for a todo that vanished before Mark done', async () => {
    await chrome.storage.local.set({
      todoReminderNotified: { 'ghost_2026-08-11': Date.now() },
      todoReminderSnoozedUntil: { ghost: Date.now() + 60000 },
      todos: JSON.stringify([])
    });

    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_ghost', 0);
    await flushAction();

    const data = await chrome.storage.local.get(['todoReminderNotified', 'todoReminderSnoozedUntil']);
    expect(data.todoReminderNotified).toEqual({});
    expect(data.todoReminderSnoozedUntil).toEqual({});
    expect(chrome.notifications._notifications['todo_reminder_ghost']).toBeUndefined();
  });

  it('clears a todo snooze when a sync invalidates its reminder state', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 59, 30));
    await seedReminder(
      [{ id: 'rent', text: 'Pay rent', completed: false, dueDate: '2026-08-11' }],
      '0'
    );
    await checkReminders();
    chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_rent', 1);
    await flushAction();
    const during = await chrome.storage.local.get('todoReminderSnoozedUntil');
    expect(during.todoReminderSnoozedUntil.rent).toBe(Date.now() + 10 * 60 * 1000);

    // A reschedule syncs the todo by id, invalidating its reminder state; the
    // snooze must be dropped with it, or it would suppress the revised
    // schedule until expiry and then lose it to the grace cutoff.
    await checkReminders(
      JSON.stringify([{ id: 'rent', text: 'Pay rent', completed: false, dueDate: '2026-08-12' }]),
      { todoId: 'rent' }
    );

    const after = await chrome.storage.local.get(['todoReminderNotified', 'todoReminderSnoozedUntil']);
    expect(after.todoReminderNotified).toEqual({});
    expect(after.todoReminderSnoozedUntil).toEqual({});
  });

  it('keeps the reminder notification available when the Mark done write fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await seedReminder([
      { id: 'plain', text: 'Finish report', completed: false, dueDate: '2026-08-11' }
    ]);
    await checkReminders();
    expect(chrome.notifications._notifications['todo_reminder_plain']).toBeTruthy();

    const setSpy = vi.spyOn(chrome.storage.local, 'set').mockImplementation((items, callback) => {
      chrome.runtime.lastError = { message: 'QUOTA_BYTES quota exceeded' };
      try {
        if (callback) callback();
      } finally {
        chrome.runtime.lastError = null;
      }
    });

    try {
      chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_plain', 0);
      await flushAction();

      // The failed write must leave the banner in place so the action can be
      // retried, and the todo itself must stay unchanged.
      expect(chrome.notifications._notifications['todo_reminder_plain']).toBeTruthy();
      const data = await chrome.storage.local.get('todos');
      expect(JSON.parse(data.todos)[0].completed).toBe(false);
    } finally {
      setSpy.mockRestore();
    }
  });

  it('keeps the reminder notification available when the Snooze write fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 11, 23, 50, 0));
    await seedReminder([
      { id: 'plain', text: 'Finish report', completed: false, dueDate: '2026-08-11' }
    ]);
    await checkReminders();
    expect(chrome.notifications._notifications['todo_reminder_plain']).toBeTruthy();
    const before = await chrome.storage.local.get(['todoReminderNotified', 'todoReminderSnoozedUntil']);

    const setSpy = vi.spyOn(chrome.storage.local, 'set').mockImplementation((items, callback) => {
      chrome.runtime.lastError = { message: 'QUOTA_BYTES quota exceeded' };
      try {
        if (callback) callback();
      } finally {
        chrome.runtime.lastError = null;
      }
    });

    try {
      chrome.notifications.onButtonClicked._listeners[0]('todo_reminder_plain', 1);
      await flushAction();

      // The failed snooze persist must leave the banner in place so the action
      // can be retried, and must not leave partial state or an alarm behind.
      expect(chrome.notifications._notifications['todo_reminder_plain']).toBeTruthy();
      const after = await chrome.storage.local.get(['todoReminderNotified', 'todoReminderSnoozedUntil']);
      expect(after).toEqual(before);
      expect(chrome.alarms._alarms['todoSnooze_plain']).toBeUndefined();
    } finally {
      setSpy.mockRestore();
    }
  });
});
